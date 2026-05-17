package com.spamifyai

import android.content.Context
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.util.Log
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import org.vosk.Model
import org.vosk.Recognizer
import java.io.File
import java.io.FileOutputStream

/**
 * SpamifySpeechRecognizer — standalone Vosk STT service.
 *
 * Manages AudioRecord + Vosk pipeline independently of the RN bridge.
 * Used directly by SpamifyForegroundService during AI call sessions.
 *
 * Callbacks:
 *   onPartial(text)  — streaming partial hypothesis
 *   onFinal(text)    — end of utterance
 *   onError(msg)     — error during capture/recognition
 *
 * Target latency: < 200ms for partial results on Snapdragon 680+
 */
class SpamifySpeechRecognizer(private val context: Context) {

    companion object {
        private const val TAG         = "SpamifySTT"
        private const val SAMPLE_RATE = 16000
        private const val MODEL_NAME  = "vosk-model-small-en-us-0.15"
        private const val CHUNK_MS    = 100
    }

    interface Listener {
        fun onPartialResult(text: String)
        fun onFinalResult(text: String)
        fun onError(message: String)
    }

    private var model:      Model?      = null
    private var recognizer: Recognizer? = null
    private var audioRecord: AudioRecord? = null
    private var captureJob: Job?        = null
    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    var listener: Listener? = null
    val transcriptChannel = Channel<String>(Channel.UNLIMITED)

    suspend fun initialize(): Boolean = withContext(Dispatchers.IO) {
        try {
            val modelDir = ensureModel()
            model      = Model(modelDir.absolutePath)
            recognizer = Recognizer(model, SAMPLE_RATE.toFloat())
            Log.d(TAG, "Vosk model loaded: $MODEL_NAME")
            true
        } catch (e: Exception) {
            Log.e(TAG, "Vosk init failed", e)
            listener?.onError("STT init failed: ${e.message}")
            false
        }
    }

    fun startListening() {
        val rec = recognizer ?: run {
            listener?.onError("Recognizer not initialized")
            return
        }

        val chunkSize = SAMPLE_RATE * CHUNK_MS / 1000 * 2
        val bufferSize = maxOf(
            AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT),
            chunkSize * 4
        )

        audioRecord = AudioRecord(
            MediaRecorder.AudioSource.VOICE_COMMUNICATION,
            SAMPLE_RATE,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
            bufferSize
        )

        if (audioRecord?.state != AudioRecord.STATE_INITIALIZED) {
            listener?.onError("AudioRecord init failed")
            return
        }

        audioRecord?.startRecording()

        captureJob = scope.launch {
            val buffer = ByteArray(chunkSize)
            var silenceMs = 0
            Log.d(TAG, "Listening started")

            while (isActive) {
                val read = audioRecord?.read(buffer, 0, chunkSize) ?: break
                if (read <= 0) continue

                val isFinal = rec.acceptWaveForm(buffer, read)
                if (isFinal) {
                    val finalText = extractText(rec.result)
                    if (finalText.isNotBlank()) {
                        Log.d(TAG, "Final: $finalText")
                        listener?.onFinalResult(finalText)
                        transcriptChannel.trySend(finalText)
                        silenceMs = 0
                    } else {
                        silenceMs += CHUNK_MS
                    }
                } else {
                    val partial = extractPartialText(rec.partialResult)
                    if (partial.isNotBlank()) {
                        listener?.onPartialResult(partial)
                        silenceMs = 0
                    } else {
                        silenceMs += CHUNK_MS
                    }
                }

                if (silenceMs >= 3000) {
                    Log.d(TAG, "3s silence detected, flushing")
                    val finalResult = extractText(rec.finalResult)
                    if (finalResult.isNotBlank()) {
                        listener?.onFinalResult(finalResult)
                        transcriptChannel.trySend(finalResult)
                    }
                    silenceMs = 0
                    rec.reset()
                }
            }
            Log.d(TAG, "Listening stopped")
        }
    }

    fun stopListening(): String {
        captureJob?.cancel()
        captureJob = null
        audioRecord?.stop()
        audioRecord?.release()
        audioRecord = null
        val final = recognizer?.let { extractText(it.finalResult) } ?: ""
        recognizer?.reset()
        return final
    }

    fun release() {
        stopListening()
        recognizer?.close()
        recognizer = null
        model?.close()
        model = null
        scope.cancel()
        transcriptChannel.close()
    }

    private fun extractText(json: String): String =
        Regex(""""text"\s*:\s*"([^"]*)"""").find(json)?.groupValues?.getOrNull(1) ?: ""

    private fun extractPartialText(json: String): String =
        Regex(""""partial"\s*:\s*"([^"]*)"""").find(json)?.groupValues?.getOrNull(1) ?: ""

    private suspend fun ensureModel(): File = withContext(Dispatchers.IO) {
        val modelDir = VoskModelDownloader.modelDir(context)
        if (!VoskModelDownloader.isReady(context)) {
            throw IllegalStateException(
                "Vosk model not downloaded yet. " +
                "Call VoskModelDownloader.download(context) first."
            )
        }
        modelDir
    }
}
