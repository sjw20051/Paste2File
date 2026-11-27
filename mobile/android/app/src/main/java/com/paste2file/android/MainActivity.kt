package com.paste2file.android

import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.view.View
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import com.google.android.material.button.MaterialButton
import com.google.android.material.switchmaterial.SwitchMaterial
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : AppCompatActivity() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var prefs: AppPrefs

    private lateinit var btnPasteAndShare: MaterialButton
    private lateinit var rgFormat: RadioGroup
    private lateinit var rbPdf: RadioButton
    private lateinit var rbTxt: RadioButton
    private lateinit var rowPdfStyle: LinearLayout
    private lateinit var rgPdfStyle: RadioGroup
    private lateinit var rbMobile: RadioButton
    private lateinit var rbA4: RadioButton
    private lateinit var swDialogue: SwitchMaterial
    private lateinit var btnSample: MaterialButton
    private lateinit var btnClear: MaterialButton
    private lateinit var etContent: EditText
    private lateinit var tvMeta: TextView
    private lateinit var btnShareText: MaterialButton
    private lateinit var btnPreview: MaterialButton

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        prefs = PrefsStore.load(this)
        bindViews()
        syncUi()
        bindListeners()
        handleIncomingIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIncomingIntent(intent)
    }

    override fun onDestroy() {
        super.onDestroy()
        scope.cancel()
    }

    private fun bindViews() {
        btnPasteAndShare = findViewById(R.id.btnPasteAndShare)
        rgFormat = findViewById(R.id.rgFormat)
        rbPdf = findViewById(R.id.rbPdf)
        rbTxt = findViewById(R.id.rbTxt)
        rowPdfStyle = findViewById(R.id.rowPdfStyle)
        rgPdfStyle = findViewById(R.id.rgPdfStyle)
        rbMobile = findViewById(R.id.rbMobile)
        rbA4 = findViewById(R.id.rbA4)
        swDialogue = findViewById(R.id.swDialogue)
        btnSample = findViewById(R.id.btnSample)
        btnClear = findViewById(R.id.btnClear)
        etContent = findViewById(R.id.etContent)
        tvMeta = findViewById(R.id.tvMeta)
        btnShareText = findViewById(R.id.btnShareText)
        btnPreview = findViewById(R.id.btnPreview)
    }

    private fun syncUi() {
        rbPdf.isChecked = prefs.format == "pdf"
        rbTxt.isChecked = prefs.format == "txt"
        rbMobile.isChecked = prefs.pdfStyle != "a4"
        rbA4.isChecked = prefs.pdfStyle == "a4"
        swDialogue.isChecked = prefs.detectDialogue

        val isPdf = prefs.format == "pdf"
        rowPdfStyle.alpha = if (isPdf) 1f else 0.45f
        swDialogue.alpha = if (isPdf) 1f else 0.45f
        updateMeta()
    }

    private fun bindListeners() {
        rgFormat.setOnCheckedChangeListener { _, checkedId ->
            prefs = prefs.copy(format = if (checkedId == R.id.rbTxt) "txt" else "pdf")
            PrefsStore.save(this, prefs)
            syncUi()
        }

        rgPdfStyle.setOnCheckedChangeListener { _, checkedId ->
            prefs = prefs.copy(pdfStyle = if (checkedId == R.id.rbA4) "a4" else "mobile")
            PrefsStore.save(this, prefs)
            syncUi()
        }

        swDialogue.setOnCheckedChangeListener { _, isChecked ->
            prefs = prefs.copy(detectDialogue = isChecked)
            PrefsStore.save(this, prefs)
        }

        etContent.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                updateMeta()
            }
        })

        btnSample.setOnClickListener {
            etContent.setText(SAMPLE_TEXT)
        }

        btnClear.setOnClickListener {
            etContent.setText("")
        }

        btnPasteAndShare.setOnClickListener {
            val clipText = readClipboardText()
            if (clipText.isBlank()) {
                Toast.makeText(this, "剪贴板里没有检测到文字，请先复制一段内容", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            etContent.setText(clipText)
            convertAndAct(clipText, previewOnly = false)
        }

        btnShareText.setOnClickListener {
            convertAndAct(etContent.text.toString(), previewOnly = false)
        }

        btnPreview.setOnClickListener {
            convertAndAct(etContent.text.toString(), previewOnly = true)
        }
    }

    private fun handleIncomingIntent(intent: Intent?) {
        if (intent?.action == Intent.ACTION_SEND && intent.type == "text/plain") {
            val sharedText = intent.getStringExtra(Intent.EXTRA_TEXT)
            if (!sharedText.isNullOrBlank()) {
                etContent.setText(sharedText)
                convertAndAct(sharedText, previewOnly = false)
            }
        }
    }

    private fun readClipboardText(): String {
        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val clip = cm.primaryClip ?: return ""
        if (clip.itemCount <= 0) return ""
        return clip.getItemAt(0).coerceToText(this)?.toString().orEmpty()
    }

    private fun updateMeta() {
        val raw = etContent.text?.toString().orEmpty()
        val count = raw.replace(Regex("\\s"), "").length
        if (raw.isBlank()) {
            tvMeta.text = "当前 0 字"
        } else {
            val smart = TextParser.buildSmartFilename(raw, prefs.format)
            tvMeta.text = "约 $count 字 · 将生成：${smart.fileName}"
        }
    }

    private fun convertAndAct(rawText: String, previewOnly: Boolean) {
        if (rawText.isBlank()) {
            Toast.makeText(this, "请先粘贴或输入一段文字", Toast.LENGTH_SHORT).show()
            return
        }
        setButtonsEnabled(false)
        scope.launch {
            try {
                val exported = withContext(Dispatchers.IO) {
                    FileExporter.export(this@MainActivity, rawText, prefs)
                }
                if (previewOnly) {
                    ShareHelper.previewFile(this@MainActivity, exported)
                } else {
                    ShareHelper.shareToWeChatOrApps(this@MainActivity, exported)
                }
            } catch (e: Exception) {
                Toast.makeText(this@MainActivity, "转换失败：${e.message}", Toast.LENGTH_LONG).show()
            } finally {
                setButtonsEnabled(true)
            }
        }
    }

    private fun setButtonsEnabled(enabled: Boolean) {
        btnPasteAndShare.isEnabled = enabled
        btnShareText.isEnabled = enabled
        btnPreview.isEnabled = enabled
        val visibility = View.VISIBLE
        btnPasteAndShare.visibility = visibility
    }

    companion object {
        private val SAMPLE_TEXT = """
            我：周末活动和聚餐安排太长了，发微信群太刷屏，帮我转成一个清爽的小文件吧。

            AI：没问题！已经为你整理好对话卡片，群友手机点开就能轻松阅读：

            ### 一、时间与集合点
            - **时间**：周六下午 14:30 集合
            - **地点**：创意园东门咖啡馆

            ### 二、行程安排
            1. 下午喝咖啡聊天、聊聊近况；
            2. 晚上 18:00 步行去旁边川菜馆聚餐。

            > 提示：这是安卓原生生成的矢量中文 PDF，体积极小，文字清晰还可以长按复制！

            我：太方便了，马上发群里！
        """.trimIndent()
    }
}
