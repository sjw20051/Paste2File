package com.paste2file.android

import android.content.Context

data class AppPrefs(
    val format: String = "pdf", // "pdf" | "txt"
    val pdfStyle: String = "mobile", // "mobile" | "a4"
    val detectDialogue: Boolean = true,
    val preserveRichFormat: Boolean = true
)

object PrefsStore {
    private const val FILE_NAME = "paste2file_prefs"
    private const val KEY_FORMAT = "format"
    private const val KEY_PDF_STYLE = "pdf_style"
    private const val KEY_DIALOGUE = "detect_dialogue"
    private const val KEY_RICH = "preserve_rich_format"

    fun load(context: Context): AppPrefs {
        val sp = context.getSharedPreferences(FILE_NAME, Context.MODE_PRIVATE)
        return AppPrefs(
            format = sp.getString(KEY_FORMAT, "pdf") ?: "pdf",
            pdfStyle = sp.getString(KEY_PDF_STYLE, "mobile") ?: "mobile",
            detectDialogue = sp.getBoolean(KEY_DIALOGUE, true),
            preserveRichFormat = sp.getBoolean(KEY_RICH, true)
        )
    }

    fun save(context: Context, prefs: AppPrefs) {
        context.getSharedPreferences(FILE_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_FORMAT, prefs.format)
            .putString(KEY_PDF_STYLE, prefs.pdfStyle)
            .putBoolean(KEY_DIALOGUE, prefs.detectDialogue)
            .putBoolean(KEY_RICH, prefs.preserveRichFormat)
            .apply()
    }
}
