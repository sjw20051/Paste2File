// CommonMark §4.5：反引号围栏信息串禁止含反引号，避免把行首 ```foo``` bar 误判为代码块
const FENCE_OPEN_RE = /^`{3,}([^\s`]*)[^`]*$/;
const FENCE_CLOSE_RE = /^`{3,}\s*$/;
const HR_RE = /^(?:---+|\*\*\*+|___+)$/;
const HEADING_RE = /^(#{1,4})\s+(.+)$/;
const TASK_ITEM_RE = /^[-*•]\s+\[([ xX])\]\s+(.*)$/;
const UNORDERED_ITEM_RE = /^[-*•]\s+/;
const ORDERED_ITEM_RE = /^\d+[.)、]\s+/;
const FOOTNOTE_DEF_RE = /^\[\^([^\]]+)\]:\s*(.+)$/;
const PIPE_SEP_RE = /^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?$/;

function isFenceBoundary(trimmedLine, insideFence) {
  return insideFence ? FENCE_CLOSE_RE.test(trimmedLine) : FENCE_OPEN_RE.test(trimmedLine);
}

module.exports = {
  FENCE_OPEN_RE,
  FENCE_CLOSE_RE,
  HR_RE,
  HEADING_RE,
  TASK_ITEM_RE,
  UNORDERED_ITEM_RE,
  ORDERED_ITEM_RE,
  FOOTNOTE_DEF_RE,
  PIPE_SEP_RE,
  isFenceBoundary
};
