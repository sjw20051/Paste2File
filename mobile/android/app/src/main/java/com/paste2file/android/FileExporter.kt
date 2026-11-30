package com.paste2file.android

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.net.Uri
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import java.io.File
import java.io.FileOutputStream
import java.util.Date
import java.util.Locale
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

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

private class PdfRowItem(
    val height: Float,
    val repeatHeader: PdfRowItem? = null,
    val draw: (Canvas, Float) -> Unit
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

    fun decodeSampledBitmap(context: Context, uri: Uri, maxDim: Int = 1400): Bitmap? {
        return runCatching {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            context.contentResolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, bounds)
            }
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return@runCatching null
            var sample = 1
            while (bounds.outWidth / sample > maxDim || bounds.outHeight / sample > maxDim) {
                sample *= 2
            }
            val opts = BitmapFactory.Options().apply { inSampleSize = sample }
            context.contentResolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, opts)
            }
        }.getOrNull()
    }

    fun export(
        context: Context,
        rawText: String,
        prefs: AppPrefs,
        richHtml: String? = null,
        imageUris: List<Uri> = emptyList()
    ): ExportedFile {
        val outputDir = File(context.cacheDir, "generated").apply { mkdirs() }
        cleanupOldFiles(outputDir, 7)

        val now = Date()
        return if (prefs.format == "txt") {
            val plain = if (rawText.isNotBlank()) rawText else TextParser.stripHtmlToPlainText(richHtml.orEmpty())
            exportTxt(plain, outputDir, now)
        } else {
            val bitmaps = imageUris.mapNotNull { decodeSampledBitmap(context, it) }
            try {
                exportPdf(rawText, outputDir, prefs, now, richHtml, bitmaps)
            } finally {
                bitmaps.forEach { runCatching { it.recycle() } }
            }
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

    private fun exportPdf(
        rawText: String,
        outputDir: File,
        prefs: AppPrefs,
        now: Date,
        richHtml: String?,
        bitmaps: List<Bitmap>
    ): ExportedFile {
        val normalized = rawText.replace("\r\n", "\n").replace("\r", "\n").trim()
        val richBlocks = if (prefs.preserveRichFormat && !richHtml.isNullOrBlank()) {
            TextParser.parseRichHtmlTablesToBlocks(richHtml)
        } else {
            null
        }

        val fallbackName = if (normalized.isEmpty() && bitmaps.isNotEmpty()) "图片文档" else "长文对话"
        val smart = TextParser.buildSmartFilename(normalized, "pdf", now, fallbackName)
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
        val tableFontSize = if (isMobile) 10.2f else 10.5f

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
        val tableHeaderPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#065F46")
            textSize = tableFontSize
            typeface = Typeface.DEFAULT_BOLD
        }
        val tableCellPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#1F2937")
            textSize = tableFontSize
            typeface = Typeface.DEFAULT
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
            strokeWidth = 0.9f
        }
        val bitmapPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)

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

            fun makeLayout(text: String, paint: TextPaint, widthPx: Int, mult: Float = 1.38f): StaticLayout {
                val safeWidth = max(24, widthPx)
                return StaticLayout.Builder.obtain(text, 0, text.length, paint, safeWidth)
                    .setAlignment(Layout.Alignment.ALIGN_NORMAL)
                    .setLineSpacing(0f, mult)
                    .setIncludePad(false)
                    .build()
            }

            fun computeColWidths(headers: List<String>, rows: List<List<String>>, totalW: Float): FloatArray {
                val colCount = max(1, max(headers.size, rows.maxOfOrNull { it.size } ?: 1))
                val weights = FloatArray(colCount) { 34f }
                val sample = listOf(headers) + rows.take(15)
                for (r in sample) {
                    for (c in 0 until colCount) {
                        val w = min(200f, tableHeaderPaint.measureText(r.getOrNull(c).orEmpty()) + 14f)
                        if (w > weights[c]) weights[c] = w
                    }
                }
                val sum = weights.sum().coerceAtLeast(1f)
                val minCol = min(42f, totalW / colCount)
                val raw = FloatArray(colCount) { i -> max(minCol, (weights[i] / sum) * totalW) }
                val rawSum = raw.sum().coerceAtLeast(1f)
                return FloatArray(colCount) { i -> (raw[i] / rawSum) * totalW }
            }

            fun buildTableRowItem(
                cells: List<String>,
                colWidths: FloatArray,
                innerX: Float,
                isHeader: Boolean,
                rowIndex: Int,
                headerRef: PdfRowItem?
            ): PdfRowItem {
                val padX = 5f
                val padY = 5f
                val paint = if (isHeader) tableHeaderPaint else tableCellPaint
                val layouts = Array(colWidths.size) { c ->
                    makeLayout(cells.getOrNull(c).orEmpty(), paint, (colWidths[c] - padX * 2).toInt(), 1.25f)
                }
                val rowH = (layouts.maxOfOrNull { it.height } ?: 12) + padY * 2
                val totalW = colWidths.sum()

                return PdfRowItem(rowH, headerRef) { c, y ->
                    fillPaint.color = when {
                        isHeader -> Color.parseColor("#ECFDF3")
                        rowIndex % 2 == 1 -> Color.parseColor("#F8FAFC")
                        else -> Color.WHITE
                    }
                    c.drawRect(innerX, y, innerX + totalW, y + rowH, fillPaint)
                    strokePaint.color = Color.parseColor("#CBD5E1")
                    c.drawRect(innerX, y, innerX + totalW, y + rowH, strokePaint)

                    var cx = innerX
                    for (colIdx in colWidths.indices) {
                        val cw = colWidths[colIdx]
                        if (colIdx > 0) {
                            c.drawLine(cx, y, cx, y + rowH, strokePaint)
                        }
                        c.save()
                        c.translate(cx + padX, y + padY)
                        layouts[colIdx].draw(c)
                        c.restore()
                        cx += cw
                    }
                }
            }

            startNewPage()

            val turns = if (richBlocks == null && prefs.detectDialogue && normalized.isNotEmpty()) {
                TextParser.detectDialogueTurns(normalized)
            } else {
                null
            }
            val isDialogue = turns != null && turns.size >= 2
            val defaultBlocks = if (richBlocks != null) richBlocks else if (!isDialogue && normalized.isNotEmpty()) {
                TextParser.parseMarkdownToBlocks(normalized)
            } else {
                emptyList()
            }
            val hasTable = defaultBlocks.any { it is ContentBlock.Table } ||
                (turns?.any { t -> TextParser.parseMarkdownToBlocks(t.body).any { it is ContentBlock.Table } } == true)

            val badgeText = when {
                isDialogue -> "对话记录"
                hasTable && bitmaps.isNotEmpty() -> "图文表格"
                hasTable -> "表格文档"
                normalized.isEmpty() && bitmaps.isNotEmpty() -> "图片转 PDF"
                bitmaps.isNotEmpty() -> "图文阅读"
                else -> "长文阅读"
            }

            // Draw Header Card
            val titlePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                color = Color.parseColor("#111827")
                textSize = if (isMobile) 16f else 18f
                typeface = Typeface.DEFAULT_BOLD
            }
            val titleLayout = makeLayout(smart.title, titlePaint, (contentW - 28f).toInt())
            val metaParts = mutableListOf(formattedTime)
            if (charCount > 0) metaParts.add("约 $charCount 字")
            if (charCount > 0) metaParts.add("约 $readMinutes 分钟")
            if (bitmaps.isNotEmpty()) metaParts.add("含 ${bitmaps.size} 张图")
            val metaLayout = makeLayout(metaParts.joinToString(" · "), metaPaint, (contentW - 28f).toInt(), 1.25f)

            val headerH = 14f + 22f + titleLayout.height + 8f + metaLayout.height + 12f
            val headerRect = RectF(marginX, cursorY, marginX + contentW, cursorY + headerH)

            fillPaint.shader = LinearGradient(
                headerRect.left, headerRect.top, headerRect.right, headerRect.bottom,
                Color.parseColor("#F3FBF7"), Color.parseColor("#F8FAFC"), Shader.TileMode.CLAMP
            )
            canvas!!.drawRoundRect(headerRect, 10f, 10f, fillPaint)
            fillPaint.shader = null
            strokePaint.color = Color.parseColor("#D9EFE3")
            canvas!!.drawRoundRect(headerRect, 10f, 10f, strokePaint)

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

            canvas!!.save()
            canvas!!.translate(marginX + 14f, cursorY + 35f + titleLayout.height + 7f)
            metaLayout.draw(canvas!!)
            canvas!!.restore()

            cursorY += headerH + 14f

            fun drawBlocks(blocks: List<ContentBlock>, palette: RolePalette?, speaker: String?, time: String?) {
                val isCard = palette != null
                val innerX = if (isCard) marginX + 13f else marginX
                val innerW = (if (isCard) contentW - 25f else contentW).toInt()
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
                            for (lineIdx in 0 until layout.lineCount) {
                                val start = layout.getLineStart(lineIdx)
                                val end = layout.getLineEnd(lineIdx)
                                val lineText = layout.text.subSequence(start, end).toString().trimEnd('\n')
                                val topPad = if (lineIdx == 0) 6f else 0f
                                val botPad = if (lineIdx == layout.lineCount - 1) 6f else 0f
                                val lh = (layout.getLineBottom(lineIdx) - layout.getLineTop(lineIdx)).toFloat()
                                val rowH = lh + topPad + botPad
                                rows.add(PdfRowItem(rowH) { c, y ->
                                    fillPaint.color = Color.parseColor("#F8FAFC")
                                    c.drawRect(innerX, y, innerX + innerW, y + rowH, fillPaint)
                                    fillPaint.color = Color.parseColor("#07C160")
                                    c.drawRect(innerX, y, innerX + 3f, y + rowH, fillPaint)
                                    val sl = makeLayout(lineText, quotePaint, innerW - 16)
                                    c.save()
                                    c.translate(innerX + 11f, y + topPad)
                                    sl.draw(c)
                                    c.restore()
                                })
                            }
                            rows.add(PdfRowItem(6f) { _, _ -> })
                        }
                        is ContentBlock.Code -> {
                            if (blk.lang.isNotEmpty()) {
                                val langText = blk.lang.uppercase(Locale.US)
                                rows.add(PdfRowItem(18f) { c, y ->
                                    fillPaint.color = Color.parseColor("#EEF2F6")
                                    c.drawRect(innerX, y, innerX + innerW, y + 18f, fillPaint)
                                    c.drawText(langText, innerX + 8f, y + 12.5f, metaPaint)
                                })
                            }
                            val layout = makeLayout(blk.text.ifEmpty { " " }, codePaint, innerW - 16)
                            for (lineIdx in 0 until layout.lineCount) {
                                val start = layout.getLineStart(lineIdx)
                                val end = layout.getLineEnd(lineIdx)
                                val lineText = layout.text.subSequence(start, end).toString().trimEnd('\n')
                                val topPad = if (lineIdx == 0) (if (blk.lang.isEmpty()) 6f else 5f) else 0f
                                val botPad = if (lineIdx == layout.lineCount - 1) 6f else 0f
                                val lh = (layout.getLineBottom(lineIdx) - layout.getLineTop(lineIdx)).toFloat()
                                val rowH = lh + topPad + botPad
                                rows.add(PdfRowItem(rowH) { c, y ->
                                    fillPaint.color = Color.parseColor("#F8FAFC")
                                    c.drawRect(innerX, y, innerX + innerW, y + rowH, fillPaint)
                                    val sl = makeLayout(lineText.ifEmpty { " " }, codePaint, innerW - 16)
                                    c.save()
                                    c.translate(innerX + 8f, y + topPad)
                                    sl.draw(c)
                                    c.restore()
                                })
                            }
                            rows.add(PdfRowItem(7f) { _, _ -> })
                        }
                        is ContentBlock.Table -> {
                            val colWidths = computeColWidths(blk.headers, blk.rows, innerW.toFloat())
                            val headerRow = buildTableRowItem(blk.headers, colWidths, innerX, true, 0, null)
                            rows.add(headerRow)
                            blk.rows.forEachIndexed { rIdx, r ->
                                rows.add(buildTableRowItem(r, colWidths, innerX, false, rIdx, headerRow))
                            }
                            rows.add(PdfRowItem(8f) { _, _ -> })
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
                    var consumedCount = 0
                    if (!firstChunk && idx < rows.size && rows[idx].repeatHeader != null) {
                        val rep = rows[idx].repeatHeader!!
                        if (cursorY + sliceH + rep.height + rows[idx].height + padBottom <= maxY) {
                            slice.add(rep)
                            sliceH += rep.height
                        }
                    }

                    while (idx < rows.size) {
                        val r = rows[idx]
                        if (consumedCount > 0 && cursorY + sliceH + r.height + padBottom > maxY) {
                            break
                        }
                        slice.add(r)
                        sliceH += r.height
                        consumedCount++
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
            } else if (defaultBlocks.isNotEmpty()) {
                drawBlocks(defaultBlocks, null, null, null)
            }

            // Draw attached / shared images cleanly without slicing
            val maxImgH = maxY - marginTop - 20f
            for (bmp in bitmaps) {
                if (bmp.width <= 0 || bmp.height <= 0) continue
                val scale = min(contentW / bmp.width.toFloat(), maxImgH / bmp.height.toFloat())
                val drawW = bmp.width * scale
                val drawH = bmp.height * scale
                if (cursorY + drawH + 10f > maxY && cursorY > marginTop + 4f) {
                    startNewPage()
                }
                val imgX = marginX + (contentW - drawW) / 2f
                val dst = RectF(imgX, cursorY, imgX + drawW, cursorY + drawH)
                val src = Rect(0, 0, bmp.width, bmp.height)
                canvas!!.drawBitmap(bmp, src, dst, bitmapPaint)
                strokePaint.color = Color.parseColor("#E5E7EB")
                canvas!!.drawRect(dst, strokePaint)
                cursorY += drawH + 12f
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
