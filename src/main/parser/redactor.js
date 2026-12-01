/**
 * 模块名称：隐私与敏感信息智能识别脱敏引擎
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：在文档预览与多格式导出前，自动识别并打码手机号、身份证号、电子邮箱、
 *           银行卡号、IPv4 地址及常见密钥令牌，同时支持自定义敏感词替换词典；
 *           处理富文本 HTML 时仅作用于正文文本节点，确保标签属性与图片数据完好无损。
 */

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

/**
 * 标准银行卡号 Luhn（模 10）校验，避免误伤 16-19 位业务订单号或物流单号
 */
function isValidLuhn(digits) {
  if (!/^\d{16,19}$/.test(digits)) return false;
  let sum = 0;
  let doubleIt = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = digits.charCodeAt(i) - 48;
    if (doubleIt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    doubleIt = !doubleIt;
  }
  return sum % 10 === 0;
}

/**
 * 解析用户自定义脱敏词典（支持换行/中文逗号分隔；支持“原词=>替换词”格式）
 */
function parseCustomTerms(rawTerms) {
  const entries = [];
  const raw = String(rawTerms || '').trim();
  if (!raw) return entries;

  for (const token of raw.split(/[\r\n,，;；]+/)) {
    const line = token.trim();
    if (!line) continue;
    const arrowIdx = line.indexOf('=>');
    if (arrowIdx > 0) {
      const from = line.slice(0, arrowIdx).trim();
      const to = line.slice(arrowIdx + 2).trim() || '•••';
      if (from) entries.push({ from, to });
    } else {
      entries.push({ from: line, to: '•••' });
    }
  }
  // 优先匹配较长词条，防止短词提前截断
  return entries.sort((a, b) => b.from.length - a.from.length);
}

/**
 * 对纯文本段落执行全套规则脱敏并累计命中统计
 */
function applyRedactionToSegment(segment, rules, customEntries, counts) {
  let out = String(segment || '');
  if (!out) return out;

  const bump = (key) => {
    counts[key] = (counts[key] || 0) + 1;
  };

  if (rules.secretKey) {
    out = out.replace(
      /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,})\b/g,
      () => {
        bump('secretKey');
        return '[已脱敏密钥]';
      }
    );
    out = out.replace(
      /\b(Bearer\s+)[A-Za-z0-9._-]{16,}\b/gi,
      (_, prefix) => {
        bump('secretKey');
        return `${prefix}[已脱敏令牌]`;
      }
    );
  }

  if (rules.idCard) {
    out = out.replace(
      /(?<!\d)([1-9]\d{5})(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}([0-9Xx])(?!\d)/g,
      (full) => {
        bump('idCard');
        return `${full.slice(0, 4)}••••••••••${full.slice(-4)}`;
      }
    );
  }

  if (rules.bankCard) {
    out = out.replace(
      /(?<!\d)(\d{4})(?:[ -]?\d{4}){2,3}[ -]?(\d{3,4})(?!\d)/g,
      (full, head, tail) => {
        const digits = full.replace(/[ -]/g, '');
        if (!isValidLuhn(digits)) return full;
        bump('bankCard');
        return `${head} •••• •••• ${tail}`;
      }
    );
  }

  if (rules.phone) {
    out = out.replace(
      /(?<!\d)(1[3-9]\d)([ -]?)(\d{4})\2(\d{4})(?!\d)/g,
      (_, p1, sep, _p2, p3) => {
        bump('phone');
        return `${p1}${sep}••••${sep}${p3}`;
      }
    );
  }

  if (rules.email) {
    out = out.replace(
      /\b([A-Za-z0-9._%+-]{1,64})@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g,
      (_, user, domain) => {
        bump('email');
        const maskedUser = user.length <= 2
          ? `${user[0]}•••`
          : `${user.slice(0, 2)}•••${user.slice(-1)}`;
        return `${maskedUser}@${domain}`;
      }
    );
  }

  if (rules.ipv4) {
    out = out.replace(
      /(?<!\d)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?!\d)/g,
      (full, a, b, c, d) => {
        if ([a, b, c, d].some((n) => Number(n) > 255)) return full;
        bump('ipv4');
        return `${a}.•.•.${d}`;
      }
    );
  }

  for (const item of customEntries) {
    const re = new RegExp(escapeRegExp(item.from), 'g');
    out = out.replace(re, () => {
      bump('custom');
      return item.to;
    });
  }

  return out;
}

/**
 * 构建人类可读的脱敏命中汇总
 */
function buildSummary(counts) {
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

/**
 * 对纯文本执行脱敏
 */
function redactText(text, options = {}) {
  const rules = { ...DEFAULT_REDACT_RULES, ...(options.redactRules || {}) };
  const customEntries = parseCustomTerms(options.customRedactTerms);
  const counts = {};
  const redacted = applyRedactionToSegment(text, rules, customEntries, counts);
  return { text: redacted, ...buildSummary(counts) };
}

/**
 * 对 HTML 字符串仅在文本节点层面执行脱敏，完全保留标签与属性（包括图片 Base64）
 */
function redactHtml(html, options = {}) {
  const source = String(html || '');
  if (!source) return { html: '', hitCount: 0, counts: {}, summaryText: '未检测到敏感信息' };

  const rules = { ...DEFAULT_REDACT_RULES, ...(options.redactRules || {}) };
  const customEntries = parseCustomTerms(options.customRedactTerms);
  const counts = {};

  const parts = source.split(/(<[^>]+>)/g);
  const result = parts
    .map((part) => {
      if (!part || part.startsWith('<')) return part;
      return applyRedactionToSegment(part, rules, customEntries, counts);
    })
    .join('');

  return { html: result, ...buildSummary(counts) };
}

/**
 * 统一对多模态转换载荷执行脱敏（当 settings.redactEnabled 为 true 时替换，否则仅返回原载荷）
 */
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

  // 若存在精修终稿，以精修终稿命中数优先；否则在 text/html 中取较大集合，避免重复计数
  const primaryStats = editedHtml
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
    hitCount: primaryStats.hitCount,
    counts: primaryStats.counts,
    summaryText: primaryStats.summaryText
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
