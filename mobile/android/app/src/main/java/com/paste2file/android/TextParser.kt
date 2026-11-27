package com.paste2file.android

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class SmartName(val title: String, val fileName: String)

data class DialogueTurn(
    val speaker: String,
    val time: String,
    val role: String, // "user" | "ai" | "third" | "note"
    val body: String
)

sealed class ContentBlock {
    data class Heading(val level: Int, val text: String) : ContentBlock()
    data class Paragraph(val lines: List<String>) : ContentBlock()
    data class BulletList(val items: List<String>) : ContentBlock()
    data class OrderedList(val items: List<Pair<String, String>>) : ContentBlock()
    data class Quote(val lines: List<String>) : ContentBlock()
    data class Code(val lang: String, val text: String) : ContentBlock()
    object Divider : ContentBlock()
}

object TextParser {
    private val WINDOWS_RESERVED = setOf(
        "CON", "PRN", "AUX", "NUL",
        "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
        "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9"
    )

    private val USER_SPEAKER_RE = Regex("^(?:我|用户|提问者?|问|user|you|me|human|q)$", RegexOption.IGNORE_CASE)
    private val AI_SPEAKER_RE = Regex(
        "^(?:ai|assistant|chatgpt|gpt|claude|gemini|deepseek|kimi|qwen|通义千问|豆包|文心一言|元宝|bot|助手|回答|答|a)$",
        RegexOption.IGNORE_CASE
    )
    private val IM_HEADER_RE_1 = Regex(
        "^([^\\s：:]{1,20}(?:\\s[^\\s：:]{1,12})?)\\s+((?:\\d{4}[-/年]\\d{1,2}[-/月]\\d{1,2}日?\\s+)?\\d{1,2}:\\d{2}(?::\\d{2})?)$"
    )
    private val IM_HEADER_RE_2 = Regex(
        "^\\[(\\d{1,2}:\\d{2}(?::\\d{2})?)\\]\\s*([^：:]{1,20})[：:]?\\s*(.*)$"
    )
    private val QA_PREFIX_RE = Regex(
        "^(我|用户|提问者?|问|回答|答|对方|助手|AI|Assistant|User|You|Human|ChatGPT|GPT|Claude|Gemini|DeepSeek|Kimi|Qwen|通义千问|豆包|文心一言|元宝|Q|A)\\s*[：:]\\s*(.*)$",
        RegexOption.IGNORE_CASE
    )

    fun formatDateTime(date: Date = Date()): Pair<String, String> {
        val full = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(date)
        val stamp = SimpleDateFormat("MMdd_HHmm", Locale.US).format(date)
        return full to stamp
    }

    fun sanitizeTitleForFilename(raw: String): String {
        if (raw.isBlank()) return ""
        var s = raw
            .replace(Regex("[\\u200B-\\u200D\\uFEFF]"), "")
            .replace(Regex("https?://\\S+", RegexOption.IGNORE_CASE), "")
            .replace(Regex("^[#>*\\-•·\\s]+"), "")
            .replace(Regex("^\\d+[.)、]\\s*"), "")
            .replace(Regex("^`+|`+$"), "")
            .replace(Regex("\\*\\*(.*?)\\*\\*"), "$1")
            .replace(Regex("__(.*?)__"), "$1")
            .replace(Regex("[\\\\/:*?\"<>|\\r\\n\\t]+"), " ")
            .replace(Regex("\\s+"), " ")
            .trim()

        val speakerPrefix = Regex("^([^：:]{1,12})[：:]\\s*(.+)$").matchEntire(s)
        if (speakerPrefix != null && speakerPrefix.groupValues[2].trim().length >= 3) {
            s = speakerPrefix.groupValues[2].trim()
        }

        s = s.replace(Regex("[。，,、；;！!？?.…\\s]+$"), "")
            .replace(Regex("^\\.+"), "")
            .trim()

        if (s.length > 22) {
            s = s.substring(0, 22).trim().replace(Regex("[。，,、；;！!？?.…\\s]+$"), "")
        }

        if (s.isEmpty() || WINDOWS_RESERVED.contains(s.uppercase(Locale.US))) {
            return ""
        }
        return s
    }

    fun extractTitle(text: String): String {
        val normalized = text.replace("\r\n", "\n").replace("\r", "\n")
        for (rawLine in normalized.split("\n")) {
            val trimmed = rawLine.trim()
            if (trimmed.isEmpty()) continue
            if (Regex("^[-_=*`~]{3,}$").matches(trimmed)) continue
            if (Regex("^.{1,20}\\s+(?:\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}\\s+)?\\d{1,2}:\\d{2}(?::\\d{2})?$").matches(trimmed)) {
                continue
            }
            val cleaned = sanitizeTitleForFilename(trimmed)
            if (cleaned.length >= 2) return cleaned
        }
        return "长文对话"
    }

    fun buildSmartFilename(text: String, ext: String, now: Date = Date()): SmartName {
        val cleanExt = ext.trimStart('.').lowercase(Locale.US)
        val title = extractTitle(text)
        val (_, stamp) = formatDateTime(now)
        return SmartName(title, "${title}_${stamp}.$cleanExt")
    }

    fun formatTxtContent(text: String): String {
        val normalized = text.replace("\r\n", "\n").replace("\r", "\n")
        return "\uFEFF" + normalized.replace("\n", "\r\n")
    }

    fun detectDialogueTurns(normalizedText: String): List<DialogueTurn>? {
        val lines = normalizedText.split("\n")
        val rawTurns = mutableListOf<Triple<String, String, MutableList<String>>>()
        var current: Triple<String, String, MutableList<String>>? = null
        var inCodeFence = false

        for (line in lines) {
            val trimmed = line.trim()
            if (trimmed.startsWith("```")) {
                inCodeFence = !inCodeFence
                current?.third?.add(line)
                continue
            }

            if (!inCodeFence) {
                val matched = matchSpeakerLine(trimmed)
                if (matched != null) {
                    current?.let { rawTurns.add(it) }
                    val initialLines = mutableListOf<String>()
                    if (matched.third.isNotEmpty()) initialLines.add(matched.third)
                    current = Triple(matched.first, matched.second, initialLines)
                    continue
                }
            }

            if (current != null) {
                current.third.add(line)
            } else if (trimmed.isNotEmpty()) {
                current = Triple("", "", mutableListOf(line))
            }
        }
        current?.let { rawTurns.add(it) }

        val namedCount = rawTurns.count { it.first.isNotEmpty() }
        if (namedCount < 2) return null

        val palette = linkedMapOf<String, String>()
        return rawTurns.mapNotNull { (speaker, time, bodyLines) ->
            val body = bodyLines.joinToString("\n").trim()
            if (speaker.isEmpty() && body.isEmpty()) return@mapNotNull null
            val role = when {
                speaker.isEmpty() -> "note"
                USER_SPEAKER_RE.matches(speaker) -> "user"
                AI_SPEAKER_RE.matches(speaker) -> "ai"
                else -> palette.getOrPut(speaker) {
                    when (palette.size % 3) {
                        0 -> "user"
                        1 -> "ai"
                        else -> "third"
                    }
                }
            }
            DialogueTurn(speaker, time, role, body)
        }
    }

    private fun matchSpeakerLine(trimmed: String): Triple<String, String, String>? {
        IM_HEADER_RE_1.matchEntire(trimmed)?.let { m ->
            val speaker = m.groupValues[1].trim()
            if (speaker.length <= 20 && !Regex("^[-*#>\\d.]+$").matches(speaker)) {
                return Triple(speaker, m.groupValues[2].trim(), "")
            }
        }
        IM_HEADER_RE_2.matchEntire(trimmed)?.let { m ->
            return Triple(m.groupValues[2].trim(), m.groupValues[1].trim(), m.groupValues[3])
        }
        QA_PREFIX_RE.matchEntire(trimmed)?.let { m ->
            return Triple(m.groupValues[1].trim(), "", m.groupValues[2])
        }
        return null
    }

    private fun stripInlineMarkdown(str: String): String {
        return str
            .replace(Regex("`([^`]+)`"), "$1")
            .replace(Regex("\\*\\*([^*]+?)\\*\\*"), "$1")
            .replace(Regex("__([^_]+?)__"), "$1")
    }

    fun parseMarkdownToBlocks(rawText: String): List<ContentBlock> {
        val lines = rawText.replace("\r\n", "\n").replace("\r", "\n").split("\n")
        val blocks = mutableListOf<ContentBlock>()
        var i = 0

        while (i < lines.size) {
            val trimmed = lines[i].trim()
            if (trimmed.isEmpty()) {
                i++
                continue
            }

            val fence = Regex("^```([a-zA-Z0-9_+-]*)$").matchEntire(trimmed)
            if (fence != null) {
                val lang = fence.groupValues[1]
                val codeLines = mutableListOf<String>()
                i++
                while (i < lines.size && !lines[i].trim().startsWith("```")) {
                    codeLines.add(lines[i])
                    i++
                }
                if (i < lines.size) i++
                blocks.add(ContentBlock.Code(lang, codeLines.joinToString("\n")))
                continue
            }

            if (Regex("^(?:---+|\\*\\*\\*+|___+)$").matches(trimmed)) {
                blocks.add(ContentBlock.Divider)
                i++
                continue
            }

            val heading = Regex("^(#{1,4})\\s+(.+)$").matchEntire(trimmed)
            if (heading != null) {
                blocks.add(ContentBlock.Heading(heading.groupValues[1].length, stripInlineMarkdown(heading.groupValues[2])))
                i++
                continue
            }

            if (trimmed.startsWith(">")) {
                val qLines = mutableListOf<String>()
                while (i < lines.size && lines[i].trim().startsWith(">")) {
                    qLines.add(stripInlineMarkdown(lines[i].trim().replaceFirst(Regex("^>\\s?"), "")))
                    i++
                }
                blocks.add(ContentBlock.Quote(qLines))
                continue
            }

            if (Regex("^[-*•]\\s+").containsMatchIn(trimmed)) {
                val items = mutableListOf<String>()
                while (i < lines.size && Regex("^[-*•]\\s+").containsMatchIn(lines[i].trim())) {
                    items.add(stripInlineMarkdown(lines[i].trim().replaceFirst(Regex("^[-*•]\\s+"), "")))
                    i++
                }
                blocks.add(ContentBlock.BulletList(items))
                continue
            }

            if (Regex("^\\d+[.)、]\\s+").containsMatchIn(trimmed)) {
                val items = mutableListOf<Pair<String, String>>()
                while (i < lines.size && Regex("^\\d+[.)、]\\s+").containsMatchIn(lines[i].trim())) {
                    val m = Regex("^(\\d+)[.)、]\\s+(.+)$").matchEntire(lines[i].trim())
                    if (m != null) {
                        items.add(m.groupValues[1] to stripInlineMarkdown(m.groupValues[2]))
                    }
                    i++
                }
                blocks.add(ContentBlock.OrderedList(items))
                continue
            }

            val para = mutableListOf<String>()
            while (i < lines.size) {
                val curTrim = lines[i].trim()
                if (
                    curTrim.isEmpty() ||
                    curTrim.startsWith("```") ||
                    Regex("^(?:---+|\\*\\*\\*+|___+)$").matches(curTrim) ||
                    Regex("^#{1,4}\\s+").containsMatchIn(curTrim) ||
                    curTrim.startsWith(">") ||
                    Regex("^[-*•]\\s+").containsMatchIn(curTrim) ||
                    Regex("^\\d+[.)、]\\s+").containsMatchIn(curTrim)
                ) {
                    break
                }
                para.add(stripInlineMarkdown(lines[i]))
                i++
            }
            blocks.add(ContentBlock.Paragraph(para))
        }

        return blocks
    }
}
