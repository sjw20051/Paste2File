package com.paste2file.android

import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Translucent zero-friction activity invoked from:
 * 1) Android text-selection menu (ACTION_PROCESS_TEXT -> "转文件发微信")
 * 2) Notification shade Quick Settings Tile ("长文转文件")
 */
class QuickConvertActivity : AppCompatActivity() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var handled = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (intent?.action == Intent.ACTION_PROCESS_TEXT) {
            val selected = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString().orEmpty()
            handled = true
            processAndShare(selected, null, emptyList())
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && !handled) {
            handled = true
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            val item = cm.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)
            val clipText = item?.coerceToText(this)?.toString().orEmpty()
            val clipHtml = item?.htmlText
            val clipImages = mutableListOf<Uri>()
            item?.uri?.let { uri ->
                val mime = contentResolver.getType(uri).orEmpty()
                if (mime.startsWith("image/")) clipImages.add(uri)
            }
            processAndShare(clipText, clipHtml, clipImages)
        }
    }

    private fun processAndShare(rawText: String, richHtml: String?, images: List<Uri>) {
        if (rawText.isBlank() && richHtml.isNullOrBlank() && images.isEmpty()) {
            Toast.makeText(this, "剪贴板里没有文字、表格或图片", Toast.LENGTH_SHORT).show()
            finish()
            return
        }
        val prefs = PrefsStore.load(this)
        val plainText = if (rawText.isNotBlank()) rawText else TextParser.stripHtmlToPlainText(richHtml.orEmpty())
        if (prefs.format == "txt" && plainText.isBlank() && images.isNotEmpty()) {
            Toast.makeText(this, "TXT 纯文本不支持图片，请打开应用切回 PDF 格式", Toast.LENGTH_LONG).show()
            finish()
            return
        }
        scope.launch {
            try {
                val exported = withContext(Dispatchers.IO) {
                    FileExporter.export(this@QuickConvertActivity, rawText, prefs, richHtml, images)
                }
                ShareHelper.shareToWeChatOrApps(this@QuickConvertActivity, exported)
            } catch (e: Exception) {
                Toast.makeText(this@QuickConvertActivity, "转换失败：${e.message}", Toast.LENGTH_LONG).show()
            } finally {
                finish()
            }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        scope.cancel()
    }
}
