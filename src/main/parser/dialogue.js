/**
 * 模块名称：多轮对话语义角色识别与轮次切分引擎
 * 所属软件：秒贴长文智能转档软件 V1.0（简称：秒贴）
 * 功能说明：自动识别问答前缀、聊天记录时间戳及多人发言轮次，并在代码围栏内屏蔽误判，
 *           为不同发言角色分配区分色系。
 */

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
const FENCE_OPEN_RE = /^`{3,}([^\s`]*)[^`]*$/;
const FENCE_CLOSE_RE = /^`{3,}\s*$/;

function matchSpeakerHeader(trimmedLine) {
  const suffixMatch = trimmedLine.match(IM_TIME_SUFFIX_RE);
  if (suffixMatch) {
    const speaker = suffixMatch[1].trim();
    if (speaker.length <= 20 && !/^[-*#>\d.]+$/.test(speaker)) {
      return { speaker, time: suffixMatch[2].trim(), firstLine: '' };
    }
  }

  const prefixMatch = trimmedLine.match(IM_TIME_PREFIX_RE);
  if (prefixMatch) {
    return {
      speaker: prefixMatch[2].trim(),
      time: prefixMatch[1].trim(),
      firstLine: prefixMatch[3] || ''
    };
  }

  const qaMatch = trimmedLine.match(QA_PREFIX_RE);
  if (qaMatch) {
    return {
      speaker: qaMatch[1].trim(),
      time: '',
      firstLine: qaMatch[2] || ''
    };
  }

  return null;
}

function detectDialogueTurns(normalizedText) {
  const lines = String(normalizedText || '').split('\n');
  const turns = [];
  let activeTurn = null;
  let insideFence = false;

  for (const line of lines) {
    const trimmed = line.trim();
    const isFenceEdge = insideFence ? FENCE_CLOSE_RE.test(trimmed) : FENCE_OPEN_RE.test(trimmed);
    if (isFenceEdge) {
      insideFence = !insideFence;
      if (activeTurn) activeTurn.lines.push(line);
      continue;
    }

    if (!insideFence) {
      const header = matchSpeakerHeader(trimmed);
      if (header) {
        if (activeTurn) turns.push(activeTurn);
        activeTurn = {
          speaker: header.speaker,
          time: header.time,
          lines: header.firstLine ? [header.firstLine] : []
        };
        continue;
      }
    }

    if (activeTurn) {
      activeTurn.lines.push(line);
    } else if (trimmed) {
      activeTurn = { speaker: '', time: '', lines: [line] };
    }
  }

  if (activeTurn) turns.push(activeTurn);

  // 至少命中两轮明确发言才按对话卡片渲染，避免正文里偶发冒号被误判
  if (turns.filter((item) => item.speaker).length < 2) {
    return null;
  }

  return turns
    .map((item) => ({
      speaker: item.speaker,
      time: item.time,
      body: item.lines.join('\n').trim()
    }))
    .filter((item) => item.speaker || item.body);
}

function resolveSpeakerRole(speaker, assignedPalette) {
  if (!speaker) return 'role-note';
  if (SELF_SPEAKER_RE.test(speaker)) return 'role-user';
  if (ASSISTANT_SPEAKER_RE.test(speaker)) return 'role-ai';

  if (!assignedPalette.has(speaker)) {
    const roles = ['role-user', 'role-ai', 'role-third'];
    assignedPalette.set(speaker, roles[assignedPalette.size % roles.length]);
  }
  return assignedPalette.get(speaker);
}

module.exports = {
  detectDialogueTurns,
  resolveSpeakerRole
};
