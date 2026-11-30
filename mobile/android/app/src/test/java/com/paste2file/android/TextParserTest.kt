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
    fun parseMarkdownToBlocks_parsesMarkdownTableAndTsvTable() {
        val md = "| 方案 | 预算 |\n| --- | --- |\n| 方案A | 150元 |\n| 方案B | 180元 |"
        val blocks = TextParser.parseMarkdownToBlocks(md)
        val tbl = blocks.filterIsInstance<ContentBlock.Table>().firstOrNull()
        assertNotNull(tbl)
        assertEquals(listOf("方案", "预算"), tbl!!.headers)
        assertEquals(2, tbl.rows.size)

        val tsv = "姓名\t得分\n张三\t95\n李四\t88"
        val tsvBlocks = TextParser.parseMarkdownToBlocks(tsv)
        val tsvTbl = tsvBlocks.filterIsInstance<ContentBlock.Table>().firstOrNull()
        assertNotNull(tsvTbl)
        assertEquals(listOf("姓名", "得分"), tsvTbl!!.headers)
        assertEquals(listOf("张三", "95"), tsvTbl.rows[0])
    }

    @Test
    fun parseRichHtmlTablesToBlocks_extractsHtmlTableCleanly() {
        val html = "<div><p>对比表</p><table><tr><th>项目</th><th>费用</th></tr><tr><td>交通</td><td>60元</td></tr><tr><td>List&lt;String&gt;</td><td>a &lt; b &amp;&amp; c &gt; d</td></tr></table></div>"
        val blocks = TextParser.parseRichHtmlTablesToBlocks(html)
        assertNotNull(blocks)
        val tbl = blocks!!.filterIsInstance<ContentBlock.Table>().firstOrNull()
        assertNotNull(tbl)
        assertEquals(listOf("项目", "费用"), tbl!!.headers)
        assertEquals(listOf("交通", "60元"), tbl.rows[0])
        assertEquals(listOf("List<String>", "a < b && c > d"), tbl.rows[1])
    }

    @Test
    fun parseMarkdownToBlocks_handlesCodeFenceWithInfoStringWithoutHanging() {
        val md = "```js title=demo.js\nconst a = 1 < 2;\n```"
        val blocks = TextParser.parseMarkdownToBlocks(md)
        assertEquals(1, blocks.size)
        val code = blocks[0] as ContentBlock.Code
        assertEquals("js", code.lang)
        assertEquals("const a = 1 < 2;", code.text)
    }

    @Test
    fun parseMarkdownToBlocks_doesNotSwallowInlineTripleBacktickLine() {
        val md = "```foo``` 是行内代码\n下一段正常正文"
        val blocks = TextParser.parseMarkdownToBlocks(md)
        assertTrue(blocks.none { it is ContentBlock.Code })
        val joined = blocks.filterIsInstance<ContentBlock.Paragraph>().flatMap { it.lines }.joinToString("\n")
        assertTrue(joined.contains("是行内代码"))
        assertTrue(joined.contains("下一段正常正文"))
    }

    @Test
    fun stripHtmlToPlainText_decodesEntitiesAfterStrippingTags() {
        val plain = TextParser.stripHtmlToPlainText("<p>Hello <b>List&lt;Int&gt;</b> &amp;lt;</p>")
        assertEquals("Hello List<Int> &lt;", plain)
    }

    @Test
    fun formatTxtContent_includesUtf8BomAndCrlf() {
        val out = TextParser.formatTxtContent("第一行\n第二行")
        assertTrue(out.startsWith("\uFEFF"))
        assertEquals("第一行\r\n第二行", out.substring(1))
    }
}
