const { FENCE_OPEN_RE, FENCE_CLOSE_RE, isFenceBoundary } = require('./syntax');

const SELF_LABELS = ['我', '用户', '提问', '提问者', '问', 'user', 'you', 'me', 'human', 'q'];
const ASSISTANT_LABELS = [
  'ai', 'assistant', 'chatgpt', 'gpt', 'claude', 'gemini',
  'deepseek', 'kimi', 'qwen', '通义千问', '豆包', '文心一言', '元宝',
  'bot', '助手', '回答', '答', 'a'
];
const ALL_QA_LABELS = [...SELF_LABELS, ...ASSISTANT_LABELS, '对方'];

const SELF_SPEAKER_RE = new RegExp(`^(?:${SELF_LABELS.join('|')})$`, 'i');
const ASSISTANT_SPEAKER_RE = new RegExp(`^(?:${ASSISTANT_LABELS.join('|')})$`, 'i');
const QA_PREFIX_RE = new RegExp(`^(${ALL_QA_LABELS.join('|')})\\s*[：:]\\s*(.*)$`, 'i');

const IM_TIME_SUFFIX_RE =
  /^([^\s：:]{1,20}(?:\s[^\s：:]{1,12})?)\s+((?:\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?\s+)?\d{1,2}:\d{2}(?::\d{2})?)$/;
const IM_TIME_PREFIX_RE = /^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*([^：:]{1,20})[：:]?\s*(.*)$/;

function matchSpeakerHeader(trimmed) {
  const suffix = trimmed.match(IM_TIME_SUFFIX_RE);
  if (suffix) {
    const speaker = suffix[1].trim();
    if (speaker.length <= 20 && !/^[-*#>\d.]+$/.test(speaker)) {
      return { speaker, time: suffix[2].trim(), firstLine: '' };
    }
  }

  const prefix = trimmed.match(IM_TIME_PREFIX_RE);
  if (prefix) {
    return {
      speaker: prefix[2].trim(),
      time: prefix[1].trim(),
      firstLine: prefix[3] || ''
    };
  }

  const qa = trimmed.match(QA_PREFIX_RE);
  if (qa) {
    return {
      speaker: qa[1].trim(),
      time: '',
      firstLine: qa[2] || ''
    };
  }

  return null;
}

function detectDialogueTurns(text) {
  const lines = String(text || '').split('\n');
  const turns = [];
  let current = null;
  let inFence = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (isFenceBoundary(trimmed, inFence)) {
      inFence = !inFence;
      if (current) current.lines.push(line);
      continue;
    }

    if (!inFence) {
      const header = matchSpeakerHeader(trimmed);
      if (header) {
        if (current) turns.push(current);
        current = {
          speaker: header.speaker,
          time: header.time,
          lines: header.firstLine ? [header.firstLine] : []
        };
        continue;
      }
    }

    if (current) {
      current.lines.push(line);
    } else if (trimmed) {
      current = { speaker: '', time: '', lines: [line] };
    }
  }

  if (current) turns.push(current);

  // Require at least two explicit turns so ordinary colons in prose don't trigger chat layout
  if (turns.filter((t) => t.speaker).length < 2) {
    return null;
  }

  return turns
    .map((t) => ({
      speaker: t.speaker,
      time: t.time,
      body: t.lines.join('\n').trim()
    }))
    .filter((t) => t.speaker || t.body);
}

function resolveSpeakerRole(speaker, palette) {
  if (!speaker) return 'role-note';
  if (SELF_SPEAKER_RE.test(speaker)) return 'role-user';
  if (ASSISTANT_SPEAKER_RE.test(speaker)) return 'role-ai';

  if (!palette.has(speaker)) {
    const roles = ['role-user', 'role-ai', 'role-third'];
    palette.set(speaker, roles[palette.size % roles.length]);
  }
  return palette.get(speaker);
}

module.exports = {
  detectDialogueTurns,
  resolveSpeakerRole,
  FENCE_OPEN_RE,
  FENCE_CLOSE_RE
};
