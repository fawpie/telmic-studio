package com.telmic.studio

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.Process
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.DataInputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.max

class MicStreamService : Service() {

    companion object {
        const val ACTION_START = "com.telmic.studio.ACTION_START"
        const val ACTION_STOP = "com.telmic.studio.ACTION_STOP"
        const val ACTION_TOGGLE_MUTE = "com.telmic.studio.ACTION_TOGGLE_MUTE"
        const val ACTION_SET_GAIN = "com.telmic.studio.ACTION_SET_GAIN"

        const val EXTRA_HOST = "host"
        const val EXTRA_PORT = "port"
        const val EXTRA_STEREO = "stereo"
        const val EXTRA_SOURCE = "source"
        const val EXTRA_TRANSPORT = "transport"
        const val EXTRA_GAIN_DB = "gain_db"

        private const val NOTIF_CHANNEL_ID = "telmic_live_stream"
        private const val NOTIF_ID = 47823

        fun sourceCodeToName(code: Int): String = when (code) {
            MediaRecorder.AudioSource.VOICE_RECOGNITION -> "VOICE_REC"
            MediaRecorder.AudioSource.CAMCORDER -> "CAMCORDER"
            MediaRecorder.AudioSource.UNPROCESSED -> "UNPROCESSED"
            MediaRecorder.AudioSource.VOICE_COMMUNICATION -> "VOICE_COMM"
            else -> "MIC"
        }

        fun isStereoSupportedOnDevice(): Boolean {
            val minBuf = AudioRecord.getMinBufferSize(
                48000,
                AudioFormat.CHANNEL_IN_STEREO,
                AudioFormat.ENCODING_PCM_16BIT
            )
            return minBuf > 0
        }
    }

    private val running = AtomicBoolean(false)
    private val muted = AtomicBoolean(false)
    private val writeLock = Any()

    private var workerThread: Thread? = null
    private var readerThread: Thread? = null
    private var pingThread: Thread? = null

    @Volatile
    private var activeSocket: Socket? = null
    @Volatile
    private var activeOut: BufferedOutputStream? = null

    private var wakeLock: PowerManager.WakeLock? = null

    private var targetHost = "127.0.0.1"
    private var targetPort = 47823
    private var requestStereo = false
    private var audioSource = MediaRecorder.AudioSource.VOICE_RECOGNITION
    private var transportLabel = "USB ADB"

    @Volatile
    private var inputGainLinear = 1.0f

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopStreaming()
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_TOGGLE_MUTE -> {
                val nextMute = !muted.get()
                muted.set(nextMute)
                StreamState.update { it.copy(muted = nextMute) }
                sendMutePacketAsync(nextMute)
                updateNotification()
                return START_STICKY
            }
            ACTION_SET_GAIN -> {
                val db = intent.getFloatExtra(EXTRA_GAIN_DB, 0f).coerceIn(-18f, 12f)
                inputGainLinear = Math.pow(10.0, db / 20.0).toFloat()
                return START_STICKY
            }
            ACTION_START, null -> {
                targetHost = intent?.getStringExtra(EXTRA_HOST) ?: "127.0.0.1"
                targetPort = intent?.getIntExtra(EXTRA_PORT, 47823) ?: 47823
                requestStereo = intent?.getBooleanExtra(EXTRA_STEREO, false) ?: false
                audioSource = intent?.getIntExtra(EXTRA_SOURCE, MediaRecorder.AudioSource.VOICE_RECOGNITION)
                    ?: MediaRecorder.AudioSource.VOICE_RECOGNITION
                transportLabel = intent?.getStringExtra(EXTRA_TRANSPORT) ?: "USB ADB"
                val gainDb = intent?.getFloatExtra(EXTRA_GAIN_DB, 0f)?.coerceIn(-18f, 12f) ?: 0f
                inputGainLinear = Math.pow(10.0, gainDb / 20.0).toFloat()
                muted.set(false)
                startStreaming()
                return START_STICKY
            }
        }
        return START_NOT_STICKY
    }

    private fun startStreaming() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            StreamState.update {
                it.copy(running = false, connected = false, errorText = "Mikrofon izni verilmedi.")
            }
            stopSelf()
            return
        }

        stopStreaming()
        running.set(true)

        val notif = buildNotification("Bağlanıyor...", false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
        } else {
            startForeground(NOTIF_ID, notif)
        }

        acquireWakeLock()

        StreamState.update {
            it.copy(
                running = true,
                connected = false,
                muted = false,
                stereoRequested = requestStereo,
                transportLabel = transportLabel,
                statusText = "PC'ye bağlanıyor ($targetHost:$targetPort)...",
                errorText = ""
            )
        }

        workerThread = Thread({ runAudioLoop() }, "TelMic-AudioCapture").apply { start() }
    }

    private fun stopStreaming() {
        running.set(false)
        closeSocket()
        try { workerThread?.join(800) } catch (_: Exception) {}
        workerThread = null
        releaseWakeLock()
        StreamState.update {
            it.copy(
                running = false,
                connected = false,
                muted = false,
                peakLeftDb = -60f,
                peakRightDb = -60f,
                latencyMs = 0,
                statusText = "Bağlantı durduruldu"
            )
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
    }

    override fun onDestroy() {
        stopStreaming()
        super.onDestroy()
    }

    private fun acquireWakeLock() {
        releaseWakeLock()
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "TelMicStudio::AudioStreamLock").apply {
            setReferenceCounted(false)
            acquire(12 * 60 * 60 * 1000L) // up to 12h streaming with screen off
        }
    }

    private fun releaseWakeLock() {
        try {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        } catch (_: Exception) {}
        wakeLock = null
    }

    private data class CaptureSetup(
        val recorder: AudioRecord,
        val sampleRate: Int,
        val channels: Int,
        val sourceName: String,
    )

    private fun openBestAudioRecord(): CaptureSetup? {
        val sampleRates = intArrayOf(48000, 44100)

        // Build candidate list: if stereo requested, try preferred source then CAMCORDER/UNPROCESSED/MIC in stereo, then fallback to mono
        val candidates = mutableListOf<Pair<Int, Int>>() // (source, channels)
        if (requestStereo) {
            candidates.add(audioSource to 2)
            for (alt in intArrayOf(
                MediaRecorder.AudioSource.CAMCORDER,
                MediaRecorder.AudioSource.UNPROCESSED,
                MediaRecorder.AudioSource.MIC
            )) {
                if (alt != audioSource) candidates.add(alt to 2)
            }
        }
        candidates.add(audioSource to 1)
        if (audioSource != MediaRecorder.AudioSource.MIC) {
            candidates.add(MediaRecorder.AudioSource.MIC to 1)
        }

        for (sr in sampleRates) {
            for ((src, ch) in candidates) {
                val chMask = if (ch == 2) AudioFormat.CHANNEL_IN_STEREO else AudioFormat.CHANNEL_IN_MONO
                val minBuf = AudioRecord.getMinBufferSize(sr, chMask, AudioFormat.ENCODING_PCM_16BIT)
                if (minBuf <= 0) continue

                // Generous HAL buffer (80ms+ or 2x minBuf) prevents OS-scheduling hardware dropouts
                val bufSize = max(minBuf * 2, 480 * ch * 2 * 8)
                try {
                    val rec = AudioRecord(src, sr, chMask, AudioFormat.ENCODING_PCM_16BIT, bufSize)
                    if (rec.state == AudioRecord.STATE_INITIALIZED) {
                        rec.startRecording()
                        if (rec.recordingState == AudioRecord.RECORDSTATE_RECORDING) {
                            return CaptureSetup(rec, sr, ch, sourceCodeToName(src))
                        }
                    }
                    rec.release()
                } catch (_: Exception) {
                    // Try next fallback candidate
                }
            }
        }
        return null
    }

    private fun runAudioLoop() {
        Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)

        val setup = openBestAudioRecord()
        if (setup == null) {
            StreamState.update {
                it.copy(
                    running = false,
                    connected = false,
                    errorText = "Mikrofon donanımı açılamadı. Başka bir uygulama mikrofonu kullanıyor olabilir."
                )
            }
            stopSelf()
            return
        }

        val recorder = setup.recorder
        val sampleRate = setup.sampleRate
        val channels = setup.channels
        val sourceName = setup.sourceName

        StreamState.update {
            it.copy(
                actualChannels = channels,
                sampleRate = sampleRate,
                audioSourceLabel = sourceName,
                statusText = if (requestStereo && channels == 1) {
                    "Cihaz stereo desteklemedi, Mono ($sourceName) açıldı — bağlanıyor..."
                } else {
                    "${if (channels == 2) "Stereo 2ch" else "Mono 1ch"} • ${sampleRate / 1000}kHz hazır — PC aranıyor..."
                }
            )
        }

        // 480 frames @ 48kHz = exact 10.0ms = 1 RNNoise frame, cuts IPC/TCP jitter in half!
        val framesPerPacket = 480
        val bytesPerPacket = framesPerPacket * channels * 2
        val pcmBytes = ByteArray(bytesPerPacket)
        val zeroBytes = ByteArray(bytesPerPacket)
        var lastMeterMs = 0L

        try {
            while (running.get()) {
                // 1) Ensure TCP connection to PC
                if (activeOut == null) {
                    try {
                        val sock = Socket()
                        sock.tcpNoDelay = true
                        sock.connect(InetSocketAddress(targetHost, targetPort), 2500)
                        val out = BufferedOutputStream(sock.getOutputStream(), 8192)
                        activeSocket = sock
                        activeOut = out

                        // Send TMIC v1 binary handshake
                        val modelName = "${Build.MANUFACTURER} ${Build.MODEL}".trim().toByteArray(Charsets.UTF_8)
                        val hs = ByteBuffer.allocate(12 + modelName.size).order(ByteOrder.LITTLE_ENDIAN)
                        hs.put('T'.code.toByte())
                        hs.put('M'.code.toByte())
                        hs.put('I'.code.toByte())
                        hs.put('C'.code.toByte())
                        hs.put(1.toByte()) // version
                        hs.put(channels.toByte())
                        hs.putInt(sampleRate)
                        hs.putShort(modelName.size.toShort())
                        hs.put(modelName)
                        synchronized(writeLock) {
                            out.write(hs.array())
                            out.flush()
                        }

                        sendJsonControl(
                            JSONObject()
                                .put("type", "config")
                                .put("channels", channels)
                                .put("sampleRate", sampleRate)
                                .put("source", sourceName)
                        )
                        if (muted.get()) {
                            sendJsonControl(JSONObject().put("type", "mute").put("muted", true))
                        }

                        startControlThreads(sock)

                        StreamState.update {
                            it.copy(
                                connected = true,
                                errorText = "",
                                statusText = "Canlı Aktarım: $transportLabel • ${if (channels == 2) "Stereo" else "Mono"}"
                            )
                        }
                        updateNotification()
                    } catch (e: Exception) {
                        closeSocket()
                        StreamState.update {
                            it.copy(
                                connected = false,
                                statusText = "PC bekleniyor ($targetHost:$targetPort)...",
                                errorText = if (targetHost == "127.0.0.1") {
                                    "USB kablo bağlı ve PC'de TelMic Studio açık olmalı (ADB tüneli otomatik kurulur)."
                                } else {
                                    "Wi-Fi PC bulunamadı: ${e.message ?: "Bağlantı reddedildi"}"
                                }
                            )
                        }
                        try { Thread.sleep(1000) } catch (_: InterruptedException) { break }
                        continue
                    }
                }

                // 2) Capture raw PCM chunk from Android AudioRecord
                val readBytes = recorder.read(pcmBytes, 0, pcmBytes.size, AudioRecord.READ_BLOCKING)
                if (readBytes <= 0) continue

                val isMuted = muted.get()
                val gain = inputGainLinear
                if (!isMuted && abs(gain - 1.0f) > 0.01f) {
                    var i = 0
                    while (i + 1 < readBytes) {
                        val raw = ((pcmBytes[i].toInt() and 0xFF) or (pcmBytes[i + 1].toInt() shl 8)).toShort().toFloat() / 32768f
                        var v = raw * gain
                        if (v > 0.9f) v = 0.9f + 0.09f * kotlin.math.tanh(((v - 0.9f) / 0.09f).toDouble()).toFloat()
                        else if (v < -0.9f) v = -0.9f + 0.09f * kotlin.math.tanh(((v + 0.9f) / 0.09f).toDouble()).toFloat()
                        val s16 = (v * 32767f).toInt().coerceIn(-32768, 32767)
                        pcmBytes[i] = (s16 and 0xFF).toByte()
                        pcmBytes[i + 1] = ((s16 shr 8) and 0xFF).toByte()
                        i += 2
                    }
                }
                val sendBuf = if (isMuted) zeroBytes else pcmBytes

                // Compute stereo L/R or mono peak dB every ~50ms for smooth UI meter
                val now = System.currentTimeMillis()
                if (now - lastMeterMs >= 45) {
                    lastMeterMs = now
                    var peakL = 0
                    var peakR = 0
                    if (!isMuted) {
                        if (channels == 2) {
                            var i = 0
                            while (i + 3 < readBytes) {
                                val sL = (pcmBytes[i].toInt() and 0xFF) or (pcmBytes[i + 1].toInt() shl 8)
                                val sR = (pcmBytes[i + 2].toInt() and 0xFF) or (pcmBytes[i + 3].toInt() shl 8)
                                val aL = abs(sL.toShort().toInt())
                                val aR = abs(sR.toShort().toInt())
                                if (aL > peakL) peakL = aL
                                if (aR > peakR) peakR = aR
                                i += 4
                            }
                        } else {
                            var i = 0
                            while (i + 1 < readBytes) {
                                val s = (pcmBytes[i].toInt() and 0xFF) or (pcmBytes[i + 1].toInt() shl 8)
                                val a = abs(s.toShort().toInt())
                                if (a > peakL) peakL = a
                                i += 2
                            }
                            peakR = peakL
                        }
                    }
                    val dbL = if (peakL > 2) (20.0 * log10(peakL / 32768.0)).toFloat().coerceIn(-60f, 0f) else -60f
                    val dbR = if (peakR > 2) (20.0 * log10(peakR / 32768.0)).toFloat().coerceIn(-60f, 0f) else -60f
                    StreamState.update { it.copy(peakLeftDb = dbL, peakRightDb = dbR) }
                }

                // 3) Send framed PCM packet [type=0x01][len:4B LE][payload]
                try {
                    sendFrame(0x01, sendBuf, readBytes)
                } catch (_: Exception) {
                    closeSocket()
                    StreamState.update {
                        it.copy(
                            connected = false,
                            statusText = "Bağlantı koptu, yeniden bağlanıyor..."
                        )
                    }
                    updateNotification()
                }
            }
        } finally {
            try { recorder.stop() } catch (_: Exception) {}
            try { recorder.release() } catch (_: Exception) {}
            closeSocket()
        }
    }

    private fun startControlThreads(sock: Socket) {
        readerThread = Thread({
            try {
                val input = DataInputStream(BufferedInputStream(sock.getInputStream()))
                val hdr = ByteArray(5)
                while (running.get() && !sock.isClosed) {
                    input.readFully(hdr)
                    val type = hdr[0].toInt() and 0xFF
                    val len = ByteBuffer.wrap(hdr, 1, 4).order(ByteOrder.LITTLE_ENDIAN).int
                    if (len < 0 || len > 65536) break
                    val payload = ByteArray(len)
                    input.readFully(payload)
                    if (type == 0x03) {
                        val obj = JSONObject(String(payload, Charsets.UTF_8))
                        if (obj.optString("type") == "pong") {
                            val sentT = obj.optLong("t", 0L)
                            if (sentT > 0L) {
                                val rtt = max(1, ((System.currentTimeMillis() - sentT) / 2L).toInt())
                                StreamState.update { it.copy(latencyMs = rtt) }
                                sendJsonControl(JSONObject().put("type", "latency").put("ms", rtt))
                            }
                        }
                    }
                }
            } catch (_: Exception) {
                // Socket closed
            }
        }, "TelMic-ControlRx").apply { start() }

        pingThread = Thread({
            while (running.get() && !sock.isClosed) {
                try {
                    Thread.sleep(1500)
                    if (!running.get() || sock.isClosed) break
                    sendJsonControl(JSONObject().put("type", "ping").put("t", System.currentTimeMillis()))
                } catch (_: Exception) {
                    break
                }
            }
        }, "TelMic-Ping").apply { start() }
    }

    private fun sendFrame(type: Int, data: ByteArray, length: Int) {
        val out = activeOut ?: return
        val hdr = ByteBuffer.allocate(5).order(ByteOrder.LITTLE_ENDIAN)
        hdr.put(type.toByte())
        hdr.putInt(length)
        synchronized(writeLock) {
            out.write(hdr.array())
            out.write(data, 0, length)
            out.flush()
        }
    }

    private fun sendJsonControl(obj: JSONObject) {
        val bytes = obj.toString().toByteArray(Charsets.UTF_8)
        try {
            sendFrame(0x02, bytes, bytes.size)
        } catch (_: Exception) {}
    }

    private fun sendMutePacketAsync(isMuted: Boolean) {
        Thread {
            sendJsonControl(JSONObject().put("type", "mute").put("muted", isMuted))
        }.start()
    }

    private fun closeSocket() {
        val s = activeSocket
        activeSocket = null
        activeOut = null
        try { s?.close() } catch (_: Exception) {}
        readerThread = null
        pingThread = null
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(
                NOTIF_CHANNEL_ID,
                "TelMic Canlı Mikrofon",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Ekran kapalıyken telefon mikrofonunu PC'ye kesintisiz aktarır"
            }
            val nm = getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(ch)
        }
    }

    private fun updateNotification() {
        val st = StreamState.current
        val text = when {
            !st.connected -> "PC bekleniyor..."
            st.muted -> "SUSTURULDU (Mute) • ${st.transportLabel}"
            else -> "Canlı (${if (st.actualChannels == 2) "Stereo" else "Mono"}) • ${st.transportLabel}"
        }
        val nm = getSystemService(NotificationManager::class.java)
        nm.notify(NOTIF_ID, buildNotification(text, st.muted))
    }

    private fun buildNotification(text: String, isMuted: Boolean): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val muteIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, MicStreamService::class.java).apply { action = ACTION_TOGGLE_MUTE },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val stopIntent = PendingIntent.getService(
            this,
            2,
            Intent(this, MicStreamService::class.java).apply { action = ACTION_STOP },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, NOTIF_CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        return builder
            .setContentTitle("TelMic Studio")
            .setContentText(text)
            .setSmallIcon(R.drawable.ic_mic_studio)
            .setOngoing(true)
            .setContentIntent(openIntent)
            .addAction(
                Notification.Action.Builder(
                    null,
                    if (isMuted) "Sesi Aç" else "Sustur (Mute)",
                    muteIntent
                ).build()
            )
            .addAction(
                Notification.Action.Builder(null, "Durdur", stopIntent).build()
            )
            .build()
    }
}
