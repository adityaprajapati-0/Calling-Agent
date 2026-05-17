package com.spamifyai

import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.facebook.react.bridge.*
import kotlinx.coroutines.*
import java.util.Locale

/**
 * TTSModule — Android TextToSpeech bridge.
 *
 * Exposed JS methods:
 *   speak(text)         → Promise<Boolean>  speaks any text, waits until done
 *   speakGreeting(text) → Promise<Boolean>  legacy alias
 *   stop()              → Promise<Boolean>
 *   isReady()           → Promise<Boolean>
 */
class TTSModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    override fun getName() = "TTSModule"

    // ── Core speak ───────────────────────────────────────────────────────────
    @ReactMethod
    fun speak(text: String, promise: Promise) {
        val tts = SpamifyTTSManager.getInstance(reactApplicationContext)
        scope.launch {
            withContext(Dispatchers.Main) {
                android.widget.Toast.makeText(reactApplicationContext, "AI Speaking: ${text.take(30)}...", android.widget.Toast.LENGTH_SHORT).show()
            }
            try {
                val success = tts.speak(text)
                withContext(Dispatchers.Main) { promise.resolve(success) }
            } catch (e: Exception) {
                withContext(Dispatchers.Main) { promise.reject("TTS_ERROR", e.message) }
            }
        }
    }

    // Legacy alias
    @ReactMethod
    fun speakGreeting(text: String?, promise: Promise) {
        speak(text?.takeIf { it.isNotBlank() }
            ?: "Hello, the person you called is unavailable. Please state your name and the reason for your call.",
            promise)
    }

    @ReactMethod
    fun stop(promise: Promise) {
        SpamifyTTSManager.getInstance(reactApplicationContext).stop()
        promise.resolve(true)
    }

    @ReactMethod
    fun isReady(promise: Promise) {
        promise.resolve(SpamifyTTSManager.getInstance(reactApplicationContext).isAvailable())
    }

    override fun onCatalystInstanceDestroy() {
        scope.cancel()
    }
}
