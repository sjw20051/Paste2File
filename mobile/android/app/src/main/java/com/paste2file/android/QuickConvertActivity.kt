package com.paste2file.android

import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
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

        // Case 1: Triggered directly from selected text menu
        if (intent?.action == Intent.ACTION_PROCESS_TEXT) {
            val selected = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)?.toString().orEmpty()
            handled = true
            processAndShare(selected)
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        // Case 2: Triggered from Quick Settings Tile — Android 10+ requires window focus to read clipboard
        if (hasFocus && !handled) {
            handled = true
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            val clipText = cm.primaryClip
                ?.takeIf { it.itemCount > 0 }
                ?.getItemAt(0)
                ?.coerceToText(this)
                ?.toString()
                .orEmpty()
            processAndShare(clipText)
        }
    }

    private fun processAndShare(rawText: String) {
        if (rawText.isBlank()) {
            Toast.makeText(this, "剪贴板里没有文字，请先复制一段对话", Toast.LENGTH_SHORT).show()
            finish()
            return
        }
        val prefs = PrefsStore.load(this)
        scope.launch {
            try {
                val exported = withContext(Dispatchers.IO) {
                    FileExporter.export(this@QuickConvertActivity, rawText, prefs)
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
