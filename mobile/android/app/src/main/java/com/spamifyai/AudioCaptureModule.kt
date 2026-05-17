package com.spamifyai

import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import kotlinx.coroutines.*

/**
 * AudioCaptureModule — captures caller audio via AudioRecord and pipes PCM
 * chunks to the Vosk STT module for streaming transcription.
 *
 * Sample rate: 16000 Hz
 * Format:      16-bit PCM mono
 * Event:       onAudioChunk { base64: String, isFinal: Boolean }
 *
 * Phase 1: Stub — audio capture scaffolded, Vosk integration in Phase 1.
 */
class AudioCaptureModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val SAMPLE_RATE = 16000
    private val CHANNEL_CONFIG = AudioFormat.CHANNEL_IN_MONO
    private val AUDIO_FORMAT = AudioFormat.ENCODING_PCM_16BIT
    private val CHUNK_DURATION_MS = 100

    private var audioRecord: AudioRecord? = null
    private var captureJob: Job? = null
    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    override fun getName() = "AudioCaptureModule"

    @ReactMethod
    fun startCapture(promise: Promise) {
        try {
            val bufferSize = AudioRecord.getMinBufferSize(SAMPLE_RATE, CHANNEL_CONFIG, AUDIO_FORMAT)
            val chunkSize = (SAMPLE_RATE * CHUNK_DURATION_MS / 1000) * 2 // 16-bit = 2 bytes/sample

            audioRecord = AudioRecord(
                MediaRecorder.AudioSource.VOICE_COMMUNICATION,
                SAMPLE_RATE,
                CHANNEL_CONFIG,
                AUDIO_FORMAT,
                bufferSize * 4
            )

            if (audioRecord?.state != AudioRecord.STATE_INITIALIZED) {
                promise.reject("INIT_FAILED", "AudioRecord initialization failed")
                return
            }

            audioRecord?.startRecording()

            captureJob = scope.launch {
                val buffer = ByteArray(chunkSize)
                while (isActive) {
                    val read = audioRecord?.read(buffer, 0, chunkSize) ?: break
                    if (read > 0) {
                        val chunk = buffer.copyOf(read)
                        val base64 = android.util.Base64.encodeToString(chunk, android.util.Base64.NO_WRAP)
                        sendAudioChunk(base64)
                    }
                }
            }

            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("CAPTURE_ERROR", e.message)
        }
    }

    @ReactMethod
    fun stopCapture(promise: Promise) {
        captureJob?.cancel()
        captureJob = null
        audioRecord?.stop()
        audioRecord?.release()
        audioRecord = null
        sendAudioChunk("", isFinal = true)
        promise.resolve(true)
    }

    private fun sendAudioChunk(base64: String, isFinal: Boolean = false) {
        val params = Arguments.createMap().apply {
            putString("base64", base64)
            putBoolean("isFinal", isFinal)
        }
        reactApplicationContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("onAudioChunk", params)
    }

    @ReactMethod
    fun addListener(eventName: String) {}

    @ReactMethod
    fun removeListeners(count: Int) {}

    override fun onCatalystInstanceDestroy() {
        scope.cancel()
        audioRecord?.release()
        audioRecord = null
    }
}
