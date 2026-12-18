package com.telmic.studio

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.MediaRecorder
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.Spinner
import android.widget.Switch
import android.widget.TextView
import kotlin.math.roundToInt

class MainActivity : Activity() {

    private val prefs by lazy { getSharedPreferences("telmic_prefs", Context.MODE_PRIVATE) }

    private lateinit var statusDot: View
    private lateinit var statusBadge: TextView
    private lateinit var statusLine: TextView
    private lateinit var errorBox: TextView
    private lateinit var stereoMeterView: StereoVuMeterView
    private lateinit var dbReadout: TextView
    private lateinit var statsLatency: TextView
    private lateinit var statsFormat: TextView

    private lateinit var btnModeUsb: Button
    private lateinit var btnModeWifi: Button
    private lateinit var wifiRow: LinearLayout
    private lateinit var ipInput: EditText
    private lateinit var btnDiscover: Button

    private lateinit var switchStereo: Switch
    private lateinit var stereoSupportHint: TextView
    private lateinit var spinnerSource: Spinner
    private lateinit var seekGain: SeekBar
    private lateinit var gainLabel: TextView
    private lateinit var switchKeepScreenOn: Switch

    private lateinit var btnStartStop: Button
    private lateinit var btnMute: Button

    private var useWifi = false
    private var inputGainDb = 0f
    private val sourceOptions = listOf(
        "Kristal Konuşma — Önerilen (VOICE_RECOGNITION)" to MediaRecorder.AudioSource.VOICE_RECOGNITION,
        "Standart Temiz Mikrofon (MIC)" to MediaRecorder.AudioSource.MIC,
        "Çift Mic Stereo (CAMCORDER)" to MediaRecorder.AudioSource.CAMCORDER,
        "Stüdyo Ham — Düşük Kazanç (UNPROCESSED)" to MediaRecorder.AudioSource.UNPROCESSED,
    )

    private val stateListener: (StreamSnapshot) -> Unit = { snap -> renderState(snap) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        useWifi = prefs.getBoolean("use_wifi", false)
        val savedIp = prefs.getString("wifi_ip", "192.168.1.100") ?: "192.168.1.100"
        // Mono primary mic by default for crystal-clear YouTube/Podcast voice (zero dual-mic phase comb-filter!)
        val savedStereo = prefs.getBoolean("stereo_v2", false)
        val savedSourceIdx = prefs.getInt("source_idx_v2", 0).coerceIn(0, sourceOptions.lastIndex)
        val savedKeepOn = prefs.getBoolean("keep_screen_on", false)
        inputGainDb = prefs.getFloat("input_gain_db", 0f).coerceIn(-18f, 12f)

        setContentView(buildStudioLayout(savedIp, savedStereo, savedSourceIdx, savedKeepOn))
        applyKeepScreenOn(savedKeepOn)
        updateModeButtons()
    }

    override fun onStart() {
        super.onStart()
        StreamState.addListener(stateListener)
    }

    override fun onStop() {
        super.onStop()
        StreamState.removeListener(stateListener)
    }

    private fun dp(v: Int): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).roundToInt()

    private fun roundedBg(fillHex: String, strokeHex: String? = null, radiusDp: Int = 14): GradientDrawable {
        return GradientDrawable().apply {
            setColor(Color.parseColor(fillHex))
            cornerRadius = dp(radiusDp).toFloat()
            if (strokeHex != null) setStroke(dp(1), Color.parseColor(strokeHex))
        }
    }

    private fun buildStudioLayout(
        savedIp: String,
        savedStereo: Boolean,
        savedSourceIdx: Int,
        savedKeepOn: Boolean
    ): View {
        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#0A0C11"))
            isFillViewport = true
        }

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(20), dp(16), dp(24))
        }
        scroll.addView(root)

        // Header
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, 0, 0, dp(14))
        }
        statusDot = View(this).apply {
            layoutParams = LinearLayout.LayoutParams(dp(12), dp(12)).apply { marginEnd = dp(10) }
            background = roundedBg("#475569", null, 99)
        }
        val titleCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        titleCol.addView(TextView(this).apply {
            text = "TelMic Studio"
            setTextColor(Color.parseColor("#EEF2F9"))
            textSize = 20f
            typeface = Typeface.DEFAULT_BOLD
        })
        titleCol.addView(TextView(this).apply {
            text = "Native Low-Latency PCM Mic"
            setTextColor(Color.parseColor("#64748B"))
            textSize = 11.5f
        })
        statusBadge = TextView(this).apply {
            text = "HAZIR"
            setTextColor(Color.parseColor("#7DD3FC"))
            textSize = 11f
            typeface = Typeface.DEFAULT_BOLD
            setPadding(dp(10), dp(5), dp(10), dp(5))
            background = roundedBg("#132338", "#38BDF8", 99)
        }
        header.addView(statusDot)
        header.addView(titleCol)
        header.addView(statusBadge)
        root.addView(header)

        // Live Stereo VU Meter Card
        val meterCard = makeCard()
        val meterHead = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        meterHead.addView(TextView(this).apply {
            text = "CANLI MİKROFON SEVİYESİ (L / R)"
            setTextColor(Color.parseColor("#94A3B8"))
            textSize = 11f
            typeface = Typeface.DEFAULT_BOLD
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        })
        dbReadout = TextView(this).apply {
            text = "-∞ dB"
            setTextColor(Color.parseColor("#38BDF8"))
            textSize = 12f
            typeface = Typeface.MONOSPACE
        }
        meterHead.addView(dbReadout)
        meterCard.addView(meterHead)

        stereoMeterView = StereoVuMeterView(this).apply {
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(48)).apply {
                topMargin = dp(8)
            }
        }
        meterCard.addView(stereoMeterView)

        val statsRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(0, dp(10), 0, 0)
        }
        statsLatency = TextView(this).apply {
            text = "Gecikme: -- ms"
            setTextColor(Color.parseColor("#CBD5E1"))
            textSize = 12f
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        statsFormat = TextView(this).apply {
            text = "48 kHz • Stereo"
            setTextColor(Color.parseColor("#10B981"))
            textSize = 12f
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.END
        }
        statsRow.addView(statsLatency)
        statsRow.addView(statsFormat)
        meterCard.addView(statsRow)

        statusLine = TextView(this).apply {
            text = "Bağlantıya hazır"
            setTextColor(Color.parseColor("#94A3B8"))
            textSize = 12f
            setPadding(0, dp(6), 0, 0)
        }
        meterCard.addView(statusLine)

        errorBox = TextView(this).apply {
            visibility = View.GONE
            setTextColor(Color.parseColor("#FCA5A5"))
            textSize = 12f
            setPadding(dp(10), dp(8), dp(10), dp(8))
            background = roundedBg("#2B1219", "#F43F5E", 10)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(8) }
        }
        meterCard.addView(errorBox)
        root.addView(meterCard)

        // Connection Mode Card (USB ADB vs Wi-Fi)
        val connCard = makeCard()
        connCard.addView(TextView(this).apply {
            text = "BAĞLANTI MODU"
            setTextColor(Color.parseColor("#94A3B8"))
            textSize = 11f
            typeface = Typeface.DEFAULT_BOLD
            setPadding(0, 0, 0, dp(8))
        })

        val modeRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        btnModeUsb = Button(this).apply {
            text = "USB (ADB)"
            isAllCaps = false
            textSize = 13f
            layoutParams = LinearLayout.LayoutParams(0, dp(42), 1f).apply { marginEnd = dp(6) }
            setOnClickListener {
                useWifi = false
                prefs.edit().putBoolean("use_wifi", false).apply()
                updateModeButtons()
            }
        }
        btnModeWifi = Button(this).apply {
            text = "Wi-Fi LAN"
            isAllCaps = false
            textSize = 13f
            layoutParams = LinearLayout.LayoutParams(0, dp(42), 1f).apply { marginStart = dp(6) }
            setOnClickListener {
                useWifi = true
                prefs.edit().putBoolean("use_wifi", true).apply()
                updateModeButtons()
            }
        }
        modeRow.addView(btnModeUsb)
        modeRow.addView(btnModeWifi)
        connCard.addView(modeRow)

        wifiRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = dp(10) }
        }
        ipInput = EditText(this).apply {
            setText(savedIp)
            hint = "PC IP (örn. 192.168.1.25)"
            inputType = InputType.TYPE_CLASS_TEXT
            setTextColor(Color.parseColor("#EEF2F9"))
            setHintTextColor(Color.parseColor("#64748B"))
            textSize = 14f
            setPadding(dp(12), dp(10), dp(12), dp(10))
            background = roundedBg("#0B0E16", "#263147", 10)
            layoutParams = LinearLayout.LayoutParams(0, dp(44), 1f).apply { marginEnd = dp(8) }
        }
        btnDiscover = Button(this).apply {
            text = "PC Bul"
            isAllCaps = false
            setTextColor(Color.parseColor("#041016"))
            typeface = Typeface.DEFAULT_BOLD
            background = roundedBg("#38BDF8", null, 10)
            layoutParams = LinearLayout.LayoutParams(dp(92), dp(44))
            setOnClickListener { discoverPcOnWifi() }
        }
        wifiRow.addView(ipInput)
        wifiRow.addView(btnDiscover)
        connCard.addView(wifiRow)
        root.addView(connCard)

        // Audio & Screen Options Card (Stereo, Mic Source, Keep Screen On)
        val optCard = makeCard()
        optCard.addView(TextView(this).apply {
            text = "STÜDYO SES & EKRAN SEÇENEKLERİ"
            setTextColor(Color.parseColor("#94A3B8"))
            textSize = 11f
            typeface = Typeface.DEFAULT_BOLD
            setPadding(0, 0, 0, dp(8))
        })

        val stereoSupported = MicStreamService.isStereoSupportedOnDevice()
        switchStereo = Switch(this).apply {
            text = "Stereo Ses Kaydı (Çift Mikrofon L/R)"
            setTextColor(Color.parseColor("#EEF2F9"))
            textSize = 14f
            isChecked = savedStereo
            setPadding(0, dp(6), 0, dp(4))
            setOnCheckedChangeListener { _, isChecked ->
                prefs.edit().putBoolean("stereo_v2", isChecked).apply()
            }
        }
        optCard.addView(switchStereo)

        stereoSupportHint = TextView(this).apply {
            text = if (stereoSupported) {
                "YouTube / Podcast anlatımı için KAPALI (Mono Ana Mic) en doğal ve kristal sesi verir. Ortam / ASMR için Stereo açabilirsin."
            } else {
                "Bu cihaz yalnızca Mono destekliyor; otomatik Mono 48 kHz kullanılacak."
            }
            setTextColor(Color.parseColor(if (stereoSupported) "#6EE7B7" else "#FDE68A"))
            textSize = 11.5f
            setPadding(0, 0, 0, dp(10))
        }
        optCard.addView(stereoSupportHint)

        optCard.addView(TextView(this).apply {
            text = "Mikrofon Kaynağı (Donanım Girişi)"
            setTextColor(Color.parseColor("#94A3B8"))
            textSize = 12f
            setPadding(0, 0, 0, dp(4))
        })
        spinnerSource = Spinner(this).apply {
            adapter = ArrayAdapter(
                this@MainActivity,
                android.R.layout.simple_spinner_dropdown_item,
                sourceOptions.map { it.first }
            )
            setSelection(savedSourceIdx)
            background = roundedBg("#0B0E16", "#263147", 10)
            setPadding(dp(8), dp(6), dp(8), dp(6))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(44)
            ).apply { bottomMargin = dp(12) }
        }
        optCard.addView(spinnerSource)

        gainLabel = TextView(this).apply {
            text = "Mikrofon Giriş Kazancı (Patlama Önleyici): ${if (inputGainDb >= 0) "+" else ""}${inputGainDb.roundToInt()} dB"
            setTextColor(Color.parseColor("#CBD5E1"))
            textSize = 12f
            setPadding(0, 0, 0, dp(4))
        }
        optCard.addView(gainLabel)

        seekGain = SeekBar(this).apply {
            max = 30 // -18 dB to +12 dB
            progress = (inputGainDb + 18f).roundToInt().coerceIn(0, 30)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(12) }
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(sb: SeekBar?, p: Int, fromUser: Boolean) {
                    inputGainDb = (p - 18).toFloat()
                    gainLabel.text = "Mikrofon Giriş Kazancı (Patlama Önleyici): ${if (inputGainDb >= 0) "+" else ""}${inputGainDb.roundToInt()} dB"
                    prefs.edit().putFloat("input_gain_db", inputGainDb).apply()
                    if (StreamState.current.running) {
                        startService(Intent(this@MainActivity, MicStreamService::class.java).apply {
                            action = MicStreamService.ACTION_SET_GAIN
                            putExtra(MicStreamService.EXTRA_GAIN_DB, inputGainDb)
                        })
                    }
                }
                override fun onStartTrackingTouch(sb: SeekBar?) {}
                override fun onStopTrackingTouch(sb: SeekBar?) {}
            })
        }
        optCard.addView(seekGain)

        switchKeepScreenOn = Switch(this).apply {
            text = "Ekranı Açık Tut"
            setTextColor(Color.parseColor("#EEF2F9"))
            textSize = 14f
            isChecked = savedKeepOn
            setPadding(0, dp(4), 0, dp(4))
            setOnCheckedChangeListener { _, isChecked ->
                prefs.edit().putBoolean("keep_screen_on", isChecked).apply()
                applyKeepScreenOn(isChecked)
            }
        }
        optCard.addView(switchKeepScreenOn)
        optCard.addView(TextView(this).apply {
            text = "Kapalı bıraksan bile Foreground Service sayesinde ekran kilitlenince ses aktarımı kesilmez."
            setTextColor(Color.parseColor("#64748B"))
            textSize = 11.5f
        })
        root.addView(optCard)

        // Big Action Buttons (Start/Stop + Mute)
        btnStartStop = Button(this).apply {
            text = "Mikrofonu Başlat"
            isAllCaps = false
            textSize = 16f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.parseColor("#041016"))
            background = roundedBg("#10B981", null, 14)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(54)
            ).apply { topMargin = dp(4) }
            setOnClickListener { toggleStreaming() }
        }
        root.addView(btnStartStop)

        btnMute = Button(this).apply {
            text = "Mikrofonu Sustur (Mute)"
            isAllCaps = false
            textSize = 15f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.parseColor("#CBD5E1"))
            background = roundedBg("#151C2B", "#263147", 14)
            isEnabled = false
            alpha = 0.5f
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(50)
            ).apply { topMargin = dp(10) }
            setOnClickListener {
                startService(Intent(this@MainActivity, MicStreamService::class.java).apply {
                    action = MicStreamService.ACTION_TOGGLE_MUTE
                })
            }
        }
        root.addView(btnMute)

        return scroll
    }

    private fun makeCard(): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(14), dp(14), dp(14))
            background = roundedBg("#121723", "#243047", 14)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { bottomMargin = dp(12) }
        }
    }

    private fun applyKeepScreenOn(keepOn: Boolean) {
        if (keepOn) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    private fun updateModeButtons() {
        if (!useWifi) {
            btnModeUsb.background = roundedBg("#132A3E", "#38BDF8", 10)
            btnModeUsb.setTextColor(Color.parseColor("#BAE6FD"))
            btnModeWifi.background = roundedBg("#0C1018", "#263147", 10)
            btnModeWifi.setTextColor(Color.parseColor("#94A3B8"))
            wifiRow.visibility = View.GONE
        } else {
            btnModeWifi.background = roundedBg("#112B26", "#10B981", 10)
            btnModeWifi.setTextColor(Color.parseColor("#A7F3D0"))
            btnModeUsb.background = roundedBg("#0C1018", "#263147", 10)
            btnModeUsb.setTextColor(Color.parseColor("#94A3B8"))
            wifiRow.visibility = View.VISIBLE
        }
    }

    private fun discoverPcOnWifi() {
        btnDiscover.isEnabled = false
        btnDiscover.text = "Aranıyor..."
        Thread {
            val found = LanDiscovery.discover()
            runOnUiThread {
                btnDiscover.isEnabled = true
                btnDiscover.text = "PC Bul"
                if (found != null) {
                    ipInput.setText(found.ip)
                    prefs.edit().putString("wifi_ip", found.ip).apply()
                    statusLine.text = "Bulundu: ${found.hostName} (${found.ip})"
                    errorBox.visibility = View.GONE
                } else {
                    errorBox.visibility = View.VISIBLE
                    errorBox.text = "Ağda TelMic Studio PC bulunamadı. Aynı Wi-Fi ağında olduğundan ve Windows Güvenlik Duvarının engellemediğinden emin ol."
                }
            }
        }.start()
    }

    private fun toggleStreaming() {
        if (StreamState.current.running) {
            startService(Intent(this, MicStreamService::class.java).apply {
                action = MicStreamService.ACTION_STOP
            })
            return
        }

        // Request RECORD_AUDIO (+ POST_NOTIFICATIONS on Android 13+)
        val needed = mutableListOf<String>()
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.RECORD_AUDIO)
        }
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (needed.isNotEmpty()) {
            requestPermissions(needed.toTypedArray(), 1001)
            return
        }

        launchStreamService()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 1001 &&
            checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        ) {
            launchStreamService()
        }
    }

    private fun launchStreamService() {
        val host = if (useWifi) ipInput.text.toString().trim().ifEmpty { "192.168.1.100" } else "127.0.0.1"
        val sourceIdx = spinnerSource.selectedItemPosition.coerceIn(0, sourceOptions.lastIndex)
        val sourceCode = sourceOptions[sourceIdx].second
        prefs.edit()
            .putString("wifi_ip", if (useWifi) host else prefs.getString("wifi_ip", "192.168.1.100"))
            .putInt("source_idx_v2", sourceIdx)
            .apply()

        val intent = Intent(this, MicStreamService::class.java).apply {
            action = MicStreamService.ACTION_START
            putExtra(MicStreamService.EXTRA_HOST, host)
            putExtra(MicStreamService.EXTRA_PORT, 47823)
            putExtra(MicStreamService.EXTRA_STEREO, switchStereo.isChecked)
            putExtra(MicStreamService.EXTRA_SOURCE, sourceCode)
            putExtra(MicStreamService.EXTRA_TRANSPORT, if (useWifi) "Wi-Fi LAN" else "USB ADB")
            putExtra(MicStreamService.EXTRA_GAIN_DB, inputGainDb)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(intent)
        } else {
            startService(intent)
        }
    }

    private fun renderState(st: StreamSnapshot) {
        stereoMeterView.setLevels(st.peakLeftDb, st.peakRightDb, st.actualChannels == 2)

        val maxDb = maxOf(st.peakLeftDb, st.peakRightDb)
        dbReadout.text = if (st.running && !st.muted && maxDb > -59f) {
            if (st.actualChannels == 2) {
                "L ${st.peakLeftDb.roundToInt()} / R ${st.peakRightDb.roundToInt()} dB"
            } else {
                "${maxDb.roundToInt()} dB"
            }
        } else if (st.muted) {
            "SUSTURULDU"
        } else {
            "-∞ dB"
        }

        statsLatency.text = if (st.connected && st.latencyMs > 0) "Gecikme: ${st.latencyMs} ms" else "Gecikme: -- ms"
        statsFormat.text = "${st.sampleRate / 1000} kHz • ${if (st.actualChannels == 2) "STEREO 2ch" else "MONO 1ch"} (${st.audioSourceLabel})"
        statusLine.text = st.statusText

        if (st.errorText.isNotBlank()) {
            errorBox.visibility = View.VISIBLE
            errorBox.text = st.errorText
        } else {
            errorBox.visibility = View.GONE
        }

        // Disable hardware capture selectors while streaming
        switchStereo.isEnabled = !st.running
        spinnerSource.isEnabled = !st.running
        btnModeUsb.isEnabled = !st.running
        btnModeWifi.isEnabled = !st.running
        ipInput.isEnabled = !st.running

        if (!st.running) {
            statusDot.background = roundedBg("#475569", null, 99)
            statusBadge.text = "HAZIR"
            statusBadge.background = roundedBg("#132338", "#38BDF8", 99)
            statusBadge.setTextColor(Color.parseColor("#7DD3FC"))

            btnStartStop.text = "Mikrofonu Başlat"
            btnStartStop.background = roundedBg("#10B981", null, 14)
            btnStartStop.setTextColor(Color.parseColor("#041016"))

            btnMute.isEnabled = false
            btnMute.alpha = 0.45f
            btnMute.text = "Mikrofonu Sustur (Mute)"
            btnMute.background = roundedBg("#151C2B", "#263147", 14)
            btnMute.setTextColor(Color.parseColor("#CBD5E1"))
        } else {
            val dotColor = when {
                st.muted -> "#F59E0B"
                st.connected -> "#10B981"
                else -> "#38BDF8"
            }
            statusDot.background = roundedBg(dotColor, null, 99)
            statusBadge.text = when {
                st.muted -> "MUTE"
                st.connected -> if (st.actualChannels == 2) "CANLI STEREO" else "CANLI MONO"
                else -> "BAĞLANIYOR"
            }
            statusBadge.background = roundedBg(if (st.muted) "#36270B" else "#0E2E24", dotColor, 99)
            statusBadge.setTextColor(Color.parseColor(if (st.muted) "#FDE68A" else "#6EE7B7"))

            btnStartStop.text = "Bağlantıyı Kes"
            btnStartStop.background = roundedBg("#E11D48", null, 14)
            btnStartStop.setTextColor(Color.WHITE)

            btnMute.isEnabled = true
            btnMute.alpha = 1.0f
            if (st.muted) {
                btnMute.text = "Sesi Aç (Şu An Susturuldu)"
                btnMute.background = roundedBg("#3B2809", "#F59E0B", 14)
                btnMute.setTextColor(Color.parseColor("#FDE68A"))
            } else {
                btnMute.text = "Mikrofonu Sustur (Mute)"
                btnMute.background = roundedBg("#151C2B", "#38BDF8", 14)
                btnMute.setTextColor(Color.parseColor("#E2E8F0"))
            }
        }
    }
}

class StereoVuMeterView(context: Context) : View(context) {
    private var leftDb = -60f
    private var rightDb = -60f
    private var isStereo = true

    private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.parseColor("#161D2C") }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#94A3B8")
        textSize = 26f
        typeface = Typeface.DEFAULT_BOLD
    }
    private val segPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val rect = RectF()

    fun setLevels(lDb: Float, rDb: Float, stereo: Boolean) {
        leftDb = lDb
        rightDb = rDb
        isStereo = stereo
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0 || h <= 0) return

        val labelW = 42f
        val gapY = 8f
        val barH = (h - gapY) / 2f

        drawBar(canvas, if (isStereo) "L" else "M", leftDb, labelW, 0f, w - labelW, barH)
        drawBar(canvas, if (isStereo) "R" else "M", rightDb, labelW, barH + gapY, w - labelW, barH)
    }

    private fun drawBar(canvas: Canvas, lbl: String, db: Float, x0: Float, y0: Float, barW: Float, barH: Float) {
        canvas.drawText(lbl, 6f, y0 + barH * 0.78f, textPaint)
        val segments = 24
        val gap = 4f
        val segW = (barW - gap * (segments - 1)) / segments
        val norm = ((db + 60f) / 60f).coerceIn(0f, 1f)
        val litCount = (norm * segments).roundToInt()

        for (i in 0 until segments) {
            val sx = x0 + i * (segW + gap)
            rect.set(sx, y0, sx + segW, y0 + barH)
            if (i < litCount) {
                val r = i.toFloat() / segments
                segPaint.color = when {
                    r > 0.86f -> Color.parseColor("#F43F5E")
                    r > 0.70f -> Color.parseColor("#F59E0B")
                    r > 0.45f -> Color.parseColor("#38BDF8")
                    else -> Color.parseColor("#10B981")
                }
                canvas.drawRoundRect(rect, 5f, 5f, segPaint)
            } else {
                canvas.drawRoundRect(rect, 5f, 5f, bgPaint)
            }
        }
    }
}
