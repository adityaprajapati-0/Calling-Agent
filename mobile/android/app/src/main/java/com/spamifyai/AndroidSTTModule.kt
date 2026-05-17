package com.spamifyai

import android.content.Intent
import android.os.Bundle
import android.speech.RecognitionListener
import android.util.Log
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule

/**
 * AndroidSTTModule — uses Android's built-in SpeechRecognizer (Google STT).
 * No model download needed. Works on any Android device with Google app.
 *
 * JS API:
 *   startListening()   — begin mic capture
 *   stopListening()    — stop and get final result
 *
 * Events:
 *   onSpeechPartial  { text: String }   — live partial text while speaking
 *   onSpeechResult   { text: String }   — final recognised text
 *   onSpeechError    { code: Int, message: String }
 *   onSpeechStart    {}                 — mic opened
 *   onSpeechEnd      {}                 — mic closed
 */
class AndroidSTTModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private var speechRecognizer: SpeechRecognizer? = null

    override fun getName() = "AndroidSTTModule"

    @ReactMethod
    fun startListening(promise: Promise) {
        currentActivity?.runOnUiThread {
            try {
                if (!SpeechRecognizer.isRecognitionAvailable(reactContext)) {
                    promise.reject("STT_UNAVAILABLE", "Speech recognition not available on this device")
                    return@runOnUiThread
                }

                // Clean up previous recognizer
                speechRecognizer?.destroy()
                
                Log.d("STT", "Creating Standard Speech Recognizer")
                speechRecognizer = SpeechRecognizer.createSpeechRecognizer(reactContext)

                speechRecognizer?.setRecognitionListener(object : RecognitionListener {

                    override fun onReadyForSpeech(params: Bundle?) {
                        Log.d("STT", "Ready for speech")
                        sendEvent("onSpeechStart", null)
                        promise.resolve(true)
                    }

                    override fun onPartialResults(partialResults: Bundle?) {
                        val results = partialResults
                            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val text = results?.firstOrNull() ?: return
                        Log.v("STT", "Partial: $text")
                        if (text.isNotBlank()) sendEvent("onSpeechPartial", text)
                    }

                    override fun onResults(results: Bundle?) {
                        val matches = results
                            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                        val text = matches?.firstOrNull() ?: ""
                        Log.i("STT", "Final Result: $text")
                        sendEvent("onSpeechResult", text)
                        sendEvent("onSpeechEnd", null)
                    }

                    override fun onEndOfSpeech() {
                        Log.d("STT", "End of speech")
                    }

                    override fun onError(error: Int) {
                        val msg = when (error) {
                            SpeechRecognizer.ERROR_AUDIO            -> "Audio recording error"
                            SpeechRecognizer.ERROR_CLIENT           -> "Client side error"
                            SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Mic permission denied"
                            SpeechRecognizer.ERROR_NETWORK          -> "Network error"
                            SpeechRecognizer.ERROR_NETWORK_TIMEOUT  -> "Network timeout"
                            SpeechRecognizer.ERROR_NO_MATCH         -> "No speech match"
                            SpeechRecognizer.ERROR_RECOGNIZER_BUSY  -> "Recognizer busy"
                            SpeechRecognizer.ERROR_SERVER           -> "Server error"
                            SpeechRecognizer.ERROR_SPEECH_TIMEOUT   -> "No speech input"
                            else                                    -> "Unknown error ($error)"
                        }
                        Log.e("STT", "Error $error: $msg")
                        val params = Arguments.createMap().apply {
                            putInt("code", error)
                            putString("message", msg)
                        }
                        reactContext
                            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                            .emit("onSpeechError", params)
                        sendEvent("onSpeechEnd", null)
                    }

                    override fun onBeginningOfSpeech() {
                        Log.d("STT", "Beginning of speech")
                        sendEvent("onSpeechStart", null)
                    }
                    override fun onRmsChanged(rmsdB: Float) {
                        val params = Arguments.createMap()
                        params.putDouble("rms", rmsdB.toDouble())
                        reactContext
                            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                            .emit("onRmsChanged", params)
                    }
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })

                val ttsManager = SpamifyTTSManager.getInstance(reactContext)
                val lang = when (ttsManager.profile.language) {
                    SpamifyTTSManager.Language.HINDI -> "hi-IN"
                    else -> "en-US"
                }

                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,
                        RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                    putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
                    putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, reactContext.packageName)
                }
                Log.d("STT", "Starting listening with language: $lang")
                speechRecognizer?.startListening(intent)

            } catch (e: Exception) {
                promise.reject("STT_ERROR", e.message)
            }
        } ?: promise.reject("NO_ACTIVITY", "No foreground activity")
    }

    @ReactMethod
    fun stopListening(promise: Promise) {
        currentActivity?.runOnUiThread {
            speechRecognizer?.stopListening()
            promise.resolve(true)
        } ?: promise.reject("NO_ACTIVITY", "No foreground activity")
    }

    @ReactMethod
    fun destroy(promise: Promise) {
        currentActivity?.runOnUiThread {
            speechRecognizer?.destroy()
            speechRecognizer = null
            promise.resolve(true)
        } ?: promise.reject("NO_ACTIVITY", "No foreground activity")
    }

    private fun sendEvent(eventName: String, text: String?) {
        val params = Arguments.createMap()
        if (text != null) params.putString("text", text)
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }

    @ReactMethod fun addListener(eventName: String) {}
    @ReactMethod fun removeListeners(count: Int) {}

    // --- VAD for interruption ---
    private var isNoiseDetecting = false
    private var noiseThread: Thread? = null

    @ReactMethod
    fun startNoiseDetection(promise: Promise) {
        if (isNoiseDetecting) {
            promise.resolve(true)
            return
        }
        isNoiseDetecting = true
        noiseThread = Thread {
            try {
                val sampleRate = 16000
                val bufferSize = android.media.AudioRecord.getMinBufferSize(
                    sampleRate,
                    android.media.AudioFormat.CHANNEL_IN_MONO,
                    android.media.AudioFormat.ENCODING_PCM_16BIT
                )
                val audioRecord = android.media.AudioRecord(
                    android.media.MediaRecorder.AudioSource.MIC,
                    sampleRate,
                    android.media.AudioFormat.CHANNEL_IN_MONO,
                    android.media.AudioFormat.ENCODING_PCM_16BIT,
                    bufferSize
                )
                
                if (android.media.audiofx.AcousticEchoCanceler.isAvailable()) {
                    val aec = android.media.audiofx.AcousticEchoCanceler.create(audioRecord.audioSessionId)
                    aec?.enabled = true
                }
                
                audioRecord.startRecording()
                val buffer = ShortArray(bufferSize)
                val startTime = System.currentTimeMillis()
                
                while (isNoiseDetecting) {
                    val read = audioRecord.read(buffer, 0, bufferSize)
                    if (read > 0) {
                        var sum = 0.0
                        for (i in 0 until read) {
                            sum += buffer[i] * buffer[i]
                        }
                        val rms = Math.sqrt(sum / read)
                        
                        // Ignore the first 1500ms of audio (barge-in guard time)
                        // to bypass audio driver initialization pops and initial speech bleed.
                        val elapsed = System.currentTimeMillis() - startTime
                        if (elapsed > 1500) {
                            // Threshold tuned to 6500.0 to filter out ambient room hiss and typical speaker bleed.
                            if (rms > 6500.0) {
                                Log.i("STT", "Interruption detected! RMS: $rms after ${elapsed}ms")
                                sendEvent("onNoiseDetected", null)
                                isNoiseDetecting = false // auto stop
                            }
                        }
                    }
                }
                audioRecord.stop()
                audioRecord.release()
            } catch (e: Exception) {
                Log.e("STT", "Noise detection error", e)
            }
        }
        noiseThread?.start()
        promise.resolve(true)
    }

    @ReactMethod
    fun stopNoiseDetection(promise: Promise) {
        isNoiseDetecting = false
        try {
            noiseThread?.join(500) // Ensure AudioRecord is fully released before returning!
        } catch (e: Exception) {
            Log.e("STT", "Error joining noise thread", e)
        }
        promise.resolve(true)
    }

    override fun onCatalystInstanceDestroy() {
        speechRecognizer?.destroy()
        speechRecognizer = null
        isNoiseDetecting = false
    }
}
