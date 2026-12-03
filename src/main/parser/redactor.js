const { DEFAULT_REDACT_RULES } = require('../config');

const RULE_LABELS = {
  phone: '手机号',
  idCard: '身份证号',
  email: '电子邮箱',
  bankCard: '银行卡号',
  ipv4: 'IPv4 地址',
  secretKey: '密钥/令牌',
  custom: '自定义词典'
};

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Check Luhn checksum on 16-19 digit sequences so order/tracking IDs aren't masked as bank cards
function isValidLuhn(digits) {
  if (!/^\d{16,19}$/.test(digits)) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (shouldDouble) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

function parseCustomTerms(rawTerms) {
  const raw = String(rawTerms || '').trim();
  if (!raw) return [];

  const entries = [];
  for (const token of raw.split(/[\r\n,，;；]+/)) {
    const line = token.trim();
    if (!line) continue;
    const sep = line.indexOf('=>');
    if (sep > 0) {
      const from = line.slice(0, sep).trim();
      const to = line.slice(sep + 2).trim() || '•••';
      if (from) entries.push({ from, to });
    } else {
      entries.push({ from: line, to: '•••' });
    }
  }
  // Longer phrases first to avoid partial prefix masking
  return entries.sort((a, b) => b.from.length - a.from.length);
}

function applyRules(segment, rules, customEntries, counts) {
  if (!segment) return segment;
  let out = String(segment);
  const hit = (key) => {
    counts[key] = (counts[key] || 0) + 1;
  };

  if (rules.secretKey) {
    out = out.replace(
      /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,})\b/g,
      () => {
        hit('secretKey');
        return '[已脱敏密钥]';
      }
    );
    out = out.replace(
      /\b(Bearer\s+)[A-Za-z0-9._-]{16,}\b/gi,
      (_, prefix) => {
        hit('secretKey');
        return `${prefix}[已脱敏令牌]`;
      }
    );
  }

  if (rules.idCard) {
    out = out.replace(
      /(?<!\d)([1-9]\d{5})(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}([0-9Xx])(?!\d)/g,
      (full) => {
        hit('idCard');
        return `${full.slice(0, 4)}••••••••••${full.slice(-4)}`;
      }
    );
  }

  if (rules.bankCard) {
    out = out.replace(
      /(?<!\d)(\d{4})(?:[ -]?\d{4}){2,3}[ -]?(\d{3,4})(?!\d)/g,
      (full, head, tail) => {
        if (!isValidLuhn(full.replace(/[ -]/g, ''))) return full;
        hit('bankCard');
        return `${head} •••• •••• ${tail}`;
      }
    );
  }

  if (rules.phone) {
    out = out.replace(
      /(?<!\d)(1[3-9]\d)([ -]?)(\d{4})\2(\d{4})(?!\d)/g,
      (_, p1, sep, _p2, p3) => {
        hit('phone');
        return `${p1}${sep}••••${sep}${p3}`;
      }
    );
  }

  if (rules.email) {
    out = out.replace(
      /\b([A-Za-z0-9._%+-]{1,64})@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g,
      (_, user, domain) => {
        hit('email');
        const masked = user.length <= 2 ? `${user[0]}•••` : `${user.slice(0, 2)}•••${user.slice(-1)}`;
        return `${masked}@${domain}`;
      }
    );
  }

  if (rules.ipv4) {
    out = out.replace(
      /(?<!\d)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?!\d)/g,
      (full, a, b, c, d) => {
        if ([a, b, c, d].some((n) => Number(n) > 255)) return full;
        hit('ipv4');
        return `${a}.•.•.${d}`;
      }
    );
  }

  for (const item of customEntries) {
    out = out.replace(new RegExp(escapeRegExp(item.from), 'g'), () => {
      hit('custom');
      return item.to;
    });
  }

  return out;
}

function summarizeHits(counts) {
  let hitCount = 0;
  const parts = [];
  for (const [key, count] of Object.entries(counts)) {
    if (!count) continue;
    hitCount += count;
    parts.push(`${RULE_LABELS[key] || key} ${count} 处`);
  }
  return {
    hitCount,
    counts,
    summaryText: parts.length ? parts.join('、') : '未检测到敏感信息'
  };
}

function redactText(text, options = {}) {
  const rules = { ...DEFAULT_REDACT_RULES, ...(options.redactRules || {}) };
  const customEntries = parseCustomTerms(options.customRedactTerms);
  const counts = {};
  const redacted = applyRules(String(text || ''), rules, customEntries, counts);
  return { text: redacted, ...summarizeHits(counts) };
}

// Mask text nodes only so tag attributes and base64 image URIs stay intact
function redactHtml(html, options = {}) {
  const source = String(html || '');
  if (!source) return { html: '', hitCount: 0, counts: {}, summaryText: '未检测到敏感信息' };

  const rules = { ...DEFAULT_REDACT_RULES, ...(options.redactRules || {}) };
  const customEntries = parseCustomTerms(options.customRedactTerms);
  const counts = {};

  const out = source
    .split(/(<[^>]+>)/g)
    .map((chunk) => (!chunk || chunk.startsWith('<') ? chunk : applyRules(chunk, rules, customEntries, counts)))
    .join('');

  return { html: out, ...summarizeHits(counts) };
}

function redactPayload(payload = {}, settings = {}) {
  const text = String(payload.text || '');
  const html = String(payload.html || '');
  const editedHtml = String(payload.editedHtml || '');
  const images = Array.isArray(payload.images) ? payload.images : [];

  if (!settings.redactEnabled) {
    return {
      payload: { ...payload, text, html, editedHtml, images },
      applied: false,
      hitCount: 0,
      counts: {},
      summaryText: '脱敏未开启'
    };
  }

  const textRes = redactText(text, settings);
  const htmlRes = html ? redactHtml(html, settings) : { html: '', hitCount: 0, counts: {}, summaryText: '未检测到敏感信息' };
  const editedRes = editedHtml ? redactHtml(editedHtml, settings) : { html: '', hitCount: 0, counts: {}, summaryText: '未检测到敏感信息' };

  const primary = editedHtml
    ? editedRes
    : (textRes.hitCount >= htmlRes.hitCount ? textRes : htmlRes);

  return {
    payload: {
      ...payload,
      text: textRes.text,
      html: htmlRes.html,
      editedHtml: editedRes.html,
      images
    },
    applied: true,
    hitCount: primary.hitCount,
    counts: primary.counts,
    summaryText: primary.summaryText
  };
}

module.exports = {
  RULE_LABELS,
  isValidLuhn,
  parseCustomTerms,
  redactText,
  redactHtml,
  redactPayload
};
