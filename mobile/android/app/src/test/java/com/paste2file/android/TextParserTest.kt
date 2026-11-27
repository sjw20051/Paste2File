package com.paste2file.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Calendar

class TextParserTest {

    @Test
    fun buildSmartFilename_stripsIllegalCharsAndUsesCleanChineseTitle() {
        val cal = Calendar.getInstance().apply { set(2026, Calendar.NOVEMBER, 27, 14, 35, 0) }
        val res = TextParser.buildSmartFilename("### 关于周末出游/安排:方案?*<>|\n详细内容", "pdf", cal.time)
        assertEquals("关于周末出游 安排 方案_1127_1435.pdf", res.fileName)
        assertFalse(res.fileName.contains("/"))
    }

    @Test
    fun extractTitle_handlesWindowsReservedNamesAndBlankInput() {
        assertEquals("长文对话", TextParser.extractTitle("CON"))
        assertEquals("长文对话", TextParser.extractTitle("  \n---\n  "))
    }

    @Test
    fun detectDialogueTurns_recognizesMultiTurnConversation() {
        val text = "我：请帮我总结会议纪要\n\nAI：好的，要点如下：\n1. 下周一评审\n\n我：收到"
        val turns = TextParser.detectDialogueTurns(text)
        assertNotNull(turns)
        assertEquals(3, turns!!.size)
        assertEquals("user", turns[0].role)
        assertEquals("ai", turns[1].role)
    }

    @Test
    fun detectDialogueTurns_doesNotFalsePositiveOnArticle() {
        val article = "第一段正文内容。\n注意：请妥善保存文件。\n第三段正文。"
        assertNull(TextParser.detectDialogueTurns(article))
    }

    @Test
    fun formatTxtContent_includesUtf8BomAndCrlf() {
        val out = TextParser.formatTxtContent("第一行\n第二行")
        assertTrue(out.startsWith("\uFEFF"))
        assertEquals("第一行\r\n第二行", out.substring(1))
    }
}
