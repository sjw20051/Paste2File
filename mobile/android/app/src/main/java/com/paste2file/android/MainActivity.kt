package com.paste2file.android

import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.Editable
import android.text.TextWatcher
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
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
    private var capturedHtml: String? = null
    private var suppressHtmlClear = false
    private val selectedImages = mutableListOf<Uri>()

    private lateinit var btnPasteAndShare: MaterialButton
    private lateinit var rgFormat: RadioGroup
    private lateinit var rbPdf: RadioButton
    private lateinit var rbTxt: RadioButton
    private lateinit var rowPdfStyle: LinearLayout
    private lateinit var rgPdfStyle: RadioGroup
    private lateinit var rbMobile: RadioButton
    private lateinit var rbA4: RadioButton
    private lateinit var swRichFormat: SwitchMaterial
    private lateinit var swDialogue: SwitchMaterial
    private lateinit var btnSample: MaterialButton
    private lateinit var btnClear: MaterialButton
    private lateinit var etContent: EditText
    private lateinit var tvMeta: TextView
    private lateinit var btnPickImages: MaterialButton
    private lateinit var btnShareText: MaterialButton
    private lateinit var btnPreview: MaterialButton

    private val pickImagesLauncher = registerForActivityResult(
        ActivityResultContracts.GetMultipleContents()
    ) { uris ->
        if (uris.isNotEmpty()) {
            selectedImages.addAll(uris)
            updateMeta()
            Toast.makeText(this, "已添加 ${uris.size} 张图片，共 ${selectedImages.size} 张", Toast.LENGTH_SHORT).show()
        }
    }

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
        swRichFormat = findViewById(R.id.swRichFormat)
        swDialogue = findViewById(R.id.swDialogue)
        btnSample = findViewById(R.id.btnSample)
        btnClear = findViewById(R.id.btnClear)
        etContent = findViewById(R.id.etContent)
        tvMeta = findViewById(R.id.tvMeta)
        btnPickImages = findViewById(R.id.btnPickImages)
        btnShareText = findViewById(R.id.btnShareText)
        btnPreview = findViewById(R.id.btnPreview)
    }

    private fun syncUi() {
        rbPdf.isChecked = prefs.format == "pdf"
        rbTxt.isChecked = prefs.format == "txt"
        rbMobile.isChecked = prefs.pdfStyle != "a4"
        rbA4.isChecked = prefs.pdfStyle == "a4"
        swRichFormat.isChecked = prefs.preserveRichFormat
        swDialogue.isChecked = prefs.detectDialogue

        val isPdf = prefs.format == "pdf"
        rowPdfStyle.alpha = if (isPdf) 1f else 0.45f
        swRichFormat.alpha = if (isPdf) 1f else 0.45f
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

        swRichFormat.setOnCheckedChangeListener { _, isChecked ->
            prefs = prefs.copy(preserveRichFormat = isChecked)
            PrefsStore.save(this, prefs)
        }

        swDialogue.setOnCheckedChangeListener { _, isChecked ->
            prefs = prefs.copy(detectDialogue = isChecked)
            PrefsStore.save(this, prefs)
        }

        etContent.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                if (!suppressHtmlClear) {
                    capturedHtml = null
                }
                updateMeta()
            }
        })

        btnSample.setOnClickListener {
            selectedImages.clear()
            setContentText(SAMPLE_TEXT, null)
        }

        btnClear.setOnClickListener {
            selectedImages.clear()
            setContentText("", null)
        }

        btnPickImages.setOnClickListener {
            pickImagesLauncher.launch("image/*")
        }

        btnPasteAndShare.setOnClickListener {
            val (clipText, clipHtml, clipImages) = readClipboardPayload()
            if (clipText.isBlank() && clipHtml.isNullOrBlank() && clipImages.isEmpty()) {
                Toast.makeText(this, "剪贴板里没有检测到文字、表格或图片", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            selectedImages.clear()
            selectedImages.addAll(clipImages)
            setContentText(clipText, clipHtml)
            convertAndAct(clipText, clipHtml, clipImages, previewOnly = false)
        }

        btnShareText.setOnClickListener {
            convertAndAct(etContent.text.toString(), capturedHtml, selectedImages.toList(), previewOnly = false)
        }

        btnPreview.setOnClickListener {
            convertAndAct(etContent.text.toString(), capturedHtml, selectedImages.toList(), previewOnly = true)
        }
    }

    private fun setContentText(text: String, html: String?) {
        capturedHtml = html
        suppressHtmlClear = true
        try {
            etContent.setText(text)
        } finally {
            suppressHtmlClear = false
        }
        updateMeta()
    }

    @Suppress("DEPRECATION")
    private fun handleIncomingIntent(intent: Intent?) {
        if (intent == null) return
        val action = intent.action
        val type = intent.type ?: return

        if (action == Intent.ACTION_SEND && type == "text/plain") {
            val sharedText = intent.getStringExtra(Intent.EXTRA_TEXT).orEmpty()
            val sharedHtml = intent.getStringExtra(Intent.EXTRA_HTML_TEXT)
            if (sharedText.isNotBlank() || !sharedHtml.isNullOrBlank()) {
                selectedImages.clear()
                setContentText(sharedText, sharedHtml)
                convertAndAct(sharedText, sharedHtml, emptyList(), previewOnly = false)
            }
        } else if (action == Intent.ACTION_SEND && type.startsWith("image/")) {
            val uri = if (Build.VERSION.SDK_INT >= 33) {
                intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                intent.getParcelableExtra(Intent.EXTRA_STREAM)
            }
            if (uri != null) {
                selectedImages.clear()
                selectedImages.add(uri)
                setContentText("", null)
                convertAndAct("", null, listOf(uri), previewOnly = false)
            }
        } else if (action == Intent.ACTION_SEND_MULTIPLE && type.startsWith("image/")) {
            val uris = if (Build.VERSION.SDK_INT >= 33) {
                intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
                intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
            }
            if (!uris.isNullOrEmpty()) {
                selectedImages.clear()
                selectedImages.addAll(uris)
                setContentText("", null)
                convertAndAct("", null, uris, previewOnly = false)
            }
        }
    }

    private fun readClipboardPayload(): Triple<String, String?, List<Uri>> {
        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        val clip = cm.primaryClip ?: return Triple("", null, emptyList())
        if (clip.itemCount <= 0) return Triple("", null, emptyList())

        val item = clip.getItemAt(0)
        val text = item.coerceToText(this)?.toString().orEmpty()
        val html = item.htmlText
        val images = mutableListOf<Uri>()
        item.uri?.let { uri ->
            val mime = contentResolver.getType(uri).orEmpty()
            if (mime.startsWith("image/")) {
                images.add(uri)
            }
        }
        return Triple(text, html, images)
    }

    private fun updateMeta() {
        val raw = etContent.text?.toString().orEmpty()
        val count = raw.replace(Regex("\\s"), "").length
        val imgNote = if (selectedImages.isNotEmpty()) " · 已选 ${selectedImages.size} 张图片" else ""
        if (raw.isBlank() && selectedImages.isEmpty()) {
            tvMeta.text = "当前 0 字"
        } else {
            val fb = if (raw.isBlank() && selectedImages.isNotEmpty()) "图片文档" else "长文对话"
            val smart = TextParser.buildSmartFilename(raw, prefs.format, fallback = fb)
            tvMeta.text = "约 $count 字$imgNote · 将生成：${smart.fileName}"
        }
        btnPickImages.text = if (selectedImages.isEmpty()) {
            "添加相册图片 / 截图合成 PDF"
        } else {
            "已添加 ${selectedImages.size} 张图片（点此继续添加）"
        }
    }

    private fun convertAndAct(
        rawText: String,
        richHtml: String?,
        images: List<Uri>,
        previewOnly: Boolean
    ) {
        if (rawText.isBlank() && richHtml.isNullOrBlank() && images.isEmpty()) {
            Toast.makeText(this, "请先粘贴文字/表格或添加图片", Toast.LENGTH_SHORT).show()
            return
        }
        val plainText = if (rawText.isNotBlank()) rawText else TextParser.stripHtmlToPlainText(richHtml.orEmpty())
        if (prefs.format == "txt" && plainText.isBlank() && images.isNotEmpty()) {
            Toast.makeText(this, "TXT 纯文本不支持图片，请先切回 PDF 格式", Toast.LENGTH_SHORT).show()
            return
        }
        setButtonsEnabled(false)
        scope.launch {
            try {
                val exported = withContext(Dispatchers.IO) {
                    FileExporter.export(this@MainActivity, rawText, prefs, richHtml, images)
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
        btnPickImages.isEnabled = enabled
    }

    companion object {
        private val SAMPLE_TEXT = """
            我：周末活动和聚餐安排太长了，顺便把两个方案费用列个表发群里，免得刷屏。

            AI：没问题！已经为你生成清晰表格和行程安排，群友手机点开就能轻松阅读：

            ### 一、方案与预算对比

            | 对比项 | 方案 A（周边露营） | 方案 B（城市慢游） |
            | --- | --- | --- |
            | 集合时间 | 周六 09:00 | 周六 14:30 |
            | 人均交通 | 60 元（拼车） | 20 元（地铁） |
            | 人均餐饮 | 150 元（烧烤） | 180 元（川菜） |

            ### 二、行程安排
            1. 下午喝咖啡聊天、聊聊近况；
            2. 晚上 18:00 步行去旁边川菜馆聚餐。

            > 提示：这是安卓原生生成的矢量中文 PDF，支持真表格边框与图片嵌入，文字清晰还能长按复制！

            我：太方便了，马上发群里！
        """.trimIndent()
    }
}
