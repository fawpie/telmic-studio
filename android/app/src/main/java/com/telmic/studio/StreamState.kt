package com.telmic.studio

import android.os.Handler
import android.os.Looper
import java.util.concurrent.CopyOnWriteArraySet

data class StreamSnapshot(
    val running: Boolean = false,
    val connected: Boolean = false,
    val muted: Boolean = false,
    val stereoRequested: Boolean = true,
    val actualChannels: Int = 1,
    val sampleRate: Int = 48000,
    val audioSourceLabel: String = "CAMCORDER",
    val transportLabel: String = "USB ADB",
    val peakLeftDb: Float = -60f,
    val peakRightDb: Float = -60f,
    val latencyMs: Int = 0,
    val statusText: String = "Bağlantıya hazır",
    val errorText: String = "",
)

object StreamState {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val listeners = CopyOnWriteArraySet<(StreamSnapshot) -> Unit>()

    @Volatile
    var current: StreamSnapshot = StreamSnapshot()
        private set

    fun update(transform: (StreamSnapshot) -> StreamSnapshot) {
        val next = transform(current)
        current = next
        mainHandler.post {
            for (l in listeners) {
                l(next)
            }
        }
    }

    fun addListener(listener: (StreamSnapshot) -> Unit) {
        listeners.add(listener)
        mainHandler.post { listener(current) }
    }

    fun removeListener(listener: (StreamSnapshot) -> Unit) {
        listeners.remove(listener)
    }
}
