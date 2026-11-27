package com.paste2file.android

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import java.io.File
import java.io.FileOutputStream
import java.util.Date
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToInt

private class PdfRowItem(val height: Float, val draw: (Canvas, Float) -> Unit)

data class ExportedFile(
    val file: File,
    val title: String,
    val format: String,
    val mimeType: String
)

private data class RolePalette(
    val bg: Int,
    val border: Int,
    val accent: Int,
    val speakerColor: Int
)

object FileExporter {
    private val ROLE_PALETTES = mapOf(
        "user" to RolePalette(
            bg = Color.parseColor("#F4FCF7"),
            border = Color.parseColor("#C8EDD8"),
            accent = Color.parseColor("#07C160"),
            speakerColor = Color.parseColor("#067A3C")
        ),
        "ai" to RolePalette(
            bg = Color.parseColor("#F8FAFC"),
            border = Color.parseColor("#E2E8F0"),
            accent = Color.parseColor("#3B82F6"),
            speakerColor = Color.parseColor("#1D4ED8")
        ),
        "third" to RolePalette(
            bg = Color.parseColor("#FFFBF5"),
            border = Color.parseColor("#F3E2C7"),
            accent = Color.parseColor("#F59E0B"),
            speakerColor = Color.parseColor("#B45309")
        ),
        "note" to RolePalette(
            bg = Color.parseColor("#FAFAFA"),
            border = Color.parseColor("#E5E7EB"),
            accent = Color.parseColor("#94A3B8"),
            speakerColor = Color.parseColor("#334155")
        )
    )

    fun export(context: Context, rawText: String, prefs: AppPrefs): ExportedFile {
        val outputDir = File(context.cacheDir, "generated").apply { mkdirs() }
        cleanupOldFiles(outputDir, 7)

        val now = Date()
        return if (prefs.format == "txt") {
            exportTxt(rawText, outputDir, now)
        } else {
            exportPdf(rawText, outputDir, prefs, now)
        }
    }

    private fun ensureUniqueFile(dir: File, fileName: String): File {
        val dot = fileName.lastIndexOf('.')
        val base = if (dot > 0) fileName.substring(0, dot) else fileName
        val ext = if (dot > 0) fileName.substring(dot) else ""
        var candidate = File(dir, fileName)
        var counter = 2
        while (candidate.exists()) {
            candidate = File(dir, "${base}_${counter}$ext")
            counter++
        }
        return candidate
    }

    private fun cleanupOldFiles(dir: File, keepDays: Int) {
        val cutoff = System.currentTimeMillis() - keepDays.toLong() * 24L * 60L * 60L * 1000L
        dir.listFiles()?.forEach { f ->
            if (f.isFile && f.lastModified() < cutoff) {
                runCatching { f.delete() }
            }
        }
    }

    private fun exportTxt(rawText: String, outputDir: File, now: Date): ExportedFile {
        val smart = TextParser.buildSmartFilename(rawText, "txt", now)
        val outFile = ensureUniqueFile(outputDir, smart.fileName)
        val content = TextParser.formatTxtContent(rawText)
        outFile.writeText(content, Charsets.UTF_8)
        return ExportedFile(outFile, smart.title, "txt", "text/plain")
    }

    private fun exportPdf(rawText: String, outputDir: File, prefs: AppPrefs, now: Date): ExportedFile {
        val normalized = rawText.replace("\r\n", "\n").replace("\r", "\n").trim()
        val smart = TextParser.buildSmartFilename(normalized, "pdf", now)
        val outFile = ensureUniqueFile(outputDir, smart.fileName)
        val (formattedTime, _) = TextParser.formatDateTime(now)
        val charCount = normalized.replace(Regex("\\s"), "").length
        val readMinutes = max(1, (charCount / 400.0).roundToInt())

        val isMobile = prefs.pdfStyle != "a4"
        val pageW = if (isMobile) 375 else 595
        val pageH = if (isMobile) 605 else 842
        val marginX = if (isMobile) 22f else 42f
        val marginTop = if (isMobile) 22f else 38f
        val footerAreaH = 30f
        val contentW = pageW - marginX * 2f
        val maxY = pageH - footerAreaH - 10f

        val baseSize = if (isMobile) 12.8f else 11.8f

        val bodyPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#1F2937")
            textSize = baseSize
            typeface = Typeface.DEFAULT
        }
        val boldPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#0F172A")
            textSize = baseSize + 1.5f
            typeface = Typeface.DEFAULT_BOLD
        }
        val quotePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#475569")
            textSize = baseSize - 0.5f
            typeface = Typeface.DEFAULT
        }
        val codePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#0F172A")
            textSize = if (isMobile) 10.4f else 9.8f
            typeface = Typeface.MONOSPACE
        }
        val metaPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#64748B")
            textSize = 10f
            typeface = Typeface.DEFAULT
        }
        val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.FILL }
        val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 1f
        }

        val doc = PdfDocument()
        try {
            var pageNum = 0
            var currentPage: PdfDocument.Page? = null
            var canvas: Canvas? = null
            var cursorY = marginTop

            fun finishCurrentPage() {
                currentPage?.let { p ->
                    val c = p.canvas
                    val footer = "第 $pageNum 页 · Paste2File"
                    val fw = metaPaint.measureText(footer)
                    c.drawText(footer, (pageW - fw) / 2f, pageH - 14f, metaPaint)
                    doc.finishPage(p)
                }
                currentPage = null
                canvas = null
            }

            fun startNewPage() {
                finishCurrentPage()
                pageNum++
                val pageInfo = PdfDocument.PageInfo.Builder(pageW, pageH, pageNum).create()
                currentPage = doc.startPage(pageInfo)
                canvas = currentPage!!.canvas
                canvas!!.drawColor(Color.WHITE)
                cursorY = marginTop
            }

            fun makeLayout(text: String, paint: TextPaint, widthPx: Int): StaticLayout {
                val safeWidth = max(40, widthPx)
                return StaticLayout.Builder.obtain(text, 0, text.length, paint, safeWidth)
                    .setAlignment(Layout.Alignment.ALIGN_NORMAL)
                    .setLineSpacing(0f, 1.38f)
                    .setIncludePad(false)
                    .build()
            }

            startNewPage()

            val turns = if (prefs.detectDialogue) TextParser.detectDialogueTurns(normalized) else null
            val isDialogue = turns != null && turns.size >= 2

            // Draw Header Card
            val titlePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#111827")
                textSize = if (isMobile) 16f else 18f
                typeface = Typeface.DEFAULT_BOLD
            }
            val titleLayout = makeLayout(smart.title, titlePaint, (contentW - 28f).toInt())
            val headerH = 14f + 22f + titleLayout.height + 24f + 8f
            val headerRect = RectF(marginX, cursorY, marginX + contentW, cursorY + headerH)

            fillPaint.shader = LinearGradient(
                headerRect.left, headerRect.top, headerRect.right, headerRect.bottom,
                Color.parseColor("#F3FBF7"), Color.parseColor("#F8FAFC"), Shader.TileMode.CLAMP
            )
            canvas!!.drawRoundRect(headerRect, 10f, 10f, fillPaint)
            fillPaint.shader = null
            strokePaint.color = Color.parseColor("#D9EFE3")
            canvas!!.drawRoundRect(headerRect, 10f, 10f, strokePaint)

            val badgeText = if (isDialogue) "对话记录" else "长文阅读"
            val badgePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#067A3C")
                textSize = 9.8f
                typeface = Typeface.DEFAULT_BOLD
            }
            val badgeW = badgePaint.measureText(badgeText) + 14f
            fillPaint.color = Color.parseColor("#DCFCE7")
            canvas!!.drawRoundRect(RectF(marginX + 14f, cursorY + 12f, marginX + 14f + badgeW, cursorY + 29f), 9f, 9f, fillPaint)
            canvas!!.drawText(badgeText, marginX + 21f, cursorY + 24f, badgePaint)

            canvas!!.save()
            canvas!!.translate(marginX + 14f, cursorY + 35f)
            titleLayout.draw(canvas!!)
            canvas!!.restore()

            val metaLine = "生成时间：$formattedTime   约 $charCount 字   预计阅读 $readMinutes 分钟"
            canvas!!.drawText(metaLine, marginX + 14f, cursorY + 35f + titleLayout.height + 16f, metaPaint)

            cursorY += headerH + 14f

            // Helper to render blocks (optionally wrapped in a dialogue card)
            fun drawBlocks(blocks: List<ContentBlock>, palette: RolePalette?, speaker: String?, time: String?) {
                val isCard = palette != null
                val innerX = if (isCard) marginX + 13f else marginX
                val innerW = (if (isCard) contentW - 25f else contentW).toInt()

                // Flatten blocks into line-level drawable items for clean page splitting
                val rows = mutableListOf<PdfRowItem>()

                for (blk in blocks) {
                    when (blk) {
                        is ContentBlock.Divider -> {
                            rows.add(PdfRowItem(14f) { c, y ->
                                strokePaint.color = Color.parseColor("#E5E7EB")
                                c.drawLine(innerX, y + 7f, innerX + innerW, y + 7f, strokePaint)
                            })
                        }
                        is ContentBlock.Heading -> {
                            val hp = TextPaint(boldPaint).apply {
                                textSize = when (blk.level) {
                                    1 -> baseSize + 2.4f
                                    2 -> baseSize + 1.4f
                                    else -> baseSize + 0.5f
                                }
                            }
                            val layout = makeLayout(blk.text, hp, innerW)
                            rows.add(PdfRowItem(layout.height + 10f) { c, y ->
                                c.save()
                                c.translate(innerX, y + 5f)
                                layout.draw(c)
                                c.restore()
                            })
                        }
                        is ContentBlock.Paragraph -> {
                            val layout = makeLayout(blk.lines.joinToString("\n"), bodyPaint, innerW)
                            for (lineIdx in 0 until layout.lineCount) {
                                val start = layout.getLineStart(lineIdx)
                                val end = layout.getLineEnd(lineIdx)
                                val lineText = layout.text.subSequence(start, end).toString().trimEnd('\n')
                                val lh = (layout.getLineBottom(lineIdx) - layout.getLineTop(lineIdx)).toFloat()
                                rows.add(PdfRowItem(lh) { c, y ->
                                    val sl = makeLayout(lineText, bodyPaint, innerW)
                                    c.save()
                                    c.translate(innerX, y)
                                    sl.draw(c)
                                    c.restore()
                                })
                            }
                            rows.add(PdfRowItem(6f) { _, _ -> })
                        }
                        is ContentBlock.BulletList -> {
                            for (item in blk.items) {
                                val layout = makeLayout(item, bodyPaint, innerW - 14)
                                rows.add(PdfRowItem(layout.height + 3f) { c, y ->
                                    fillPaint.color = Color.parseColor("#07C160")
                                    c.drawCircle(innerX + 5f, y + baseSize * 0.6f, 2.2f, fillPaint)
                                    c.save()
                                    c.translate(innerX + 14f, y)
                                    layout.draw(c)
                                    c.restore()
                                })
                            }
                            rows.add(PdfRowItem(5f) { _, _ -> })
                        }
                        is ContentBlock.OrderedList -> {
                            for ((num, item) in blk.items) {
                                val layout = makeLayout(item, bodyPaint, innerW - 22)
                                rows.add(PdfRowItem(layout.height + 3f) { c, y ->
                                    c.drawText("$num.", innerX, y + baseSize, metaPaint)
                                    c.save()
                                    c.translate(innerX + 20f, y)
                                    layout.draw(c)
                                    c.restore()
                                })
                            }
                            rows.add(PdfRowItem(5f) { _, _ -> })
                        }
                        is ContentBlock.Quote -> {
                            val layout = makeLayout(blk.lines.joinToString("\n"), quotePaint, innerW - 16)
                            val h = layout.height + 12f
                            rows.add(PdfRowItem(h + 4f) { c, y ->
                                fillPaint.color = Color.parseColor("#F8FAFC")
                                c.drawRect(innerX, y, innerX + innerW, y + h, fillPaint)
                                fillPaint.color = Color.parseColor("#07C160")
                                c.drawRect(innerX, y, innerX + 3f, y + h, fillPaint)
                                c.save()
                                c.translate(innerX + 11f, y + 6f)
                                layout.draw(c)
                                c.restore()
                            })
                        }
                        is ContentBlock.Code -> {
                            val layout = makeLayout(blk.text, codePaint, innerW - 16)
                            val langH = if (blk.lang.isNotEmpty()) 17f else 0f
                            val h = langH + layout.height + 14f
                            rows.add(PdfRowItem(h + 5f) { c, y ->
                                fillPaint.color = Color.parseColor("#F8FAFC")
                                c.drawRoundRect(RectF(innerX, y, innerX + innerW, y + h), 6f, 6f, fillPaint)
                                strokePaint.color = Color.parseColor("#E2E8F0")
                                c.drawRoundRect(RectF(innerX, y, innerX + innerW, y + h), 6f, 6f, strokePaint)
                                if (blk.lang.isNotEmpty()) {
                                    fillPaint.color = Color.parseColor("#EEF2F6")
                                    c.drawRect(innerX + 1f, y + 1f, innerX + innerW - 1f, y + langH, fillPaint)
                                    c.drawText(blk.lang.uppercase(Locale.US), innerX + 8f, y + 12.5f, metaPaint)
                                }
                                c.save()
                                c.translate(innerX + 8f, y + langH + 7f)
                                layout.draw(c)
                                c.restore()
                            })
                        }
                    }
                }

                var idx = 0
                var firstChunk = true
                while (idx < rows.size || (firstChunk && !speaker.isNullOrEmpty())) {
                    val padTop = if (isCard) 10f else 0f
                    val padBottom = if (isCard) 10f else 0f
                    val headerHNeed = if (firstChunk && !speaker.isNullOrEmpty()) 18f else 0f
                    val firstRowH = if (idx < rows.size) rows[idx].height else 0f

                    if (cursorY + padTop + headerHNeed + firstRowH + padBottom > maxY && cursorY > marginTop + 4f) {
                        startNewPage()
                    }

                    val slice = mutableListOf<PdfRowItem>()
                    var sliceH = padTop + headerHNeed
                    while (idx < rows.size) {
                        val r = rows[idx]
                        if (slice.isNotEmpty() && cursorY + sliceH + r.height + padBottom > maxY) {
                            break
                        }
                        slice.add(r)
                        sliceH += r.height
                        idx++
                    }
                    val totalSegH = sliceH + padBottom

                    if (palette != null) {
                        val rect = RectF(marginX, cursorY, marginX + contentW, cursorY + totalSegH)
                        fillPaint.color = palette.bg
                        canvas!!.drawRoundRect(rect, 9f, 9f, fillPaint)
                        strokePaint.color = palette.border
                        canvas!!.drawRoundRect(rect, 9f, 9f, strokePaint)

                        canvas!!.save()
                        val clipPath = android.graphics.Path().apply {
                            addRoundRect(rect, 9f, 9f, android.graphics.Path.Direction.CW)
                        }
                        canvas!!.clipPath(clipPath)
                        fillPaint.color = palette.accent
                        canvas!!.drawRect(marginX, cursorY, marginX + 3.5f, cursorY + totalSegH, fillPaint)
                        canvas!!.restore()
                    }

                    var y = cursorY + padTop
                    if (firstChunk && !speaker.isNullOrEmpty() && palette != null) {
                        val spPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                            color = palette.speakerColor
                            textSize = 11.2f
                            typeface = Typeface.DEFAULT_BOLD
                        }
                        canvas!!.drawText(speaker, innerX, y + 11f, spPaint)
                        if (!time.isNullOrEmpty()) {
                            val tw = metaPaint.measureText(time)
                            canvas!!.drawText(time, marginX + contentW - 12f - tw, y + 11f, metaPaint)
                        }
                        y += 18f
                    }

                    for (r in slice) {
                        r.draw(canvas!!, y)
                        y += r.height
                    }

                    cursorY += totalSegH
                    firstChunk = false
                    if (idx < rows.size) {
                        startNewPage()
                    }
                }

                if (isCard) cursorY += 10f
            }

            if (isDialogue && turns != null) {
                for (turn in turns) {
                    val palette = ROLE_PALETTES[turn.role] ?: ROLE_PALETTES["note"]!!
                    val blocks = TextParser.parseMarkdownToBlocks(turn.body)
                    drawBlocks(blocks, palette, turn.speaker, turn.time)
                }
            } else {
                val blocks = TextParser.parseMarkdownToBlocks(normalized)
                drawBlocks(blocks, null, null, null)
            }

            finishCurrentPage()
            FileOutputStream(outFile).use { fos ->
                doc.writeTo(fos)
            }
        } finally {
            doc.close()
        }

        return ExportedFile(outFile, smart.title, "pdf", "application/pdf")
    }
}
