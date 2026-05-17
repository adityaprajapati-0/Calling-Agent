package com.spamifyai

import android.content.Context
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import kotlinx.coroutines.*
import org.vosk.Model
import org.vosk.Recognizer
import java.io.File
import java.io.FileOutputStream

/**
 * VoskSTTModule — Vosk offline speech-to-text bridge.
 *
 * Model: vosk-model-small-en-us-0.15 (~40MB, bundled in assets/vosk-model)
 *
 * Events emitted to JS:
 *   onPartialResult  { text: String }        — partial hypothesis
 *   onFinalResult    { text: String }        — final sentence
 *   onSTTError       { message: String }
 *
 * Flow:
 *   1. JS calls initModel()       — loads model from assets once
 *   2. AudioCaptureModule emits PCM chunks (base64)
 *   3. JS calls acceptWaveform(base64) per chunk
 *   4. Vosk fires partial / final events back to JS
 */
class VoskSTTModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private var model: Model? = null
    private var recognizer: Recognizer? = null
    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())
    private val SAMPLE_RATE = 16000.0f

    override fun getName() = "VoskSTTModule"

    @ReactMethod
    fun initModel(promise: Promise) {
        scope.launch {
            try {
                val modelDir = copyModelFromAssets()
                model = Model(modelDir.absolutePath)
                recognizer = Recognizer(model, SAMPLE_RATE)
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("VOSK_INIT_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun acceptWaveform(base64Pcm: String, promise: Promise) {
        val rec = recognizer ?: run {
            promise.reject("NOT_INITIALIZED", "Call initModel() first")
            return
        }

        scope.launch {
            try {
                val pcm = android.util.Base64.decode(base64Pcm, android.util.Base64.NO_WRAP)
                val accepted = rec.acceptWaveForm(pcm, pcm.size)

                if (accepted) {
                    sendEvent("onFinalResult", rec.result.let { json ->
                        extractText(json)
                    })
                } else {
                    sendEvent("onPartialResult", rec.partialResult.let { json ->
                        extractPartialText(json)
                    })
                }
                promise.resolve(accepted)
            } catch (e: Exception) {
                sendEvent("onSTTError", e.message ?: "Unknown error")
                promise.reject("VOSK_ACCEPT_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun getFinalResult(promise: Promise) {
        val rec = recognizer ?: run { promise.resolve(""); return }
        promise.resolve(extractText(rec.finalResult))
    }

    @ReactMethod
    fun reset(promise: Promise) {
        recognizer?.reset()
        promise.resolve(true)
    }

    @ReactMethod
    fun release(promise: Promise) {
        recognizer?.close()
        recognizer = null
        model?.close()
        model = null
        promise.resolve(true)
    }

    private fun extractText(json: String): String =
        Regex(""""text"\s*:\s*"([^"]*)"""").find(json)?.groupValues?.get(1) ?: ""

    private fun extractPartialText(json: String): String =
        Regex(""""partial"\s*:\s*"([^"]*)"""").find(json)?.groupValues?.get(1) ?: ""

    private fun copyModelFromAssets(): File {
        val modelName = "vosk-model-small-en-us-0.15"
        val outDir = File(reactApplicationContext.filesDir, modelName)
        if (outDir.exists() && File(outDir, "am/final.mdl").exists()) {
            return outDir
        }
        outDir.mkdirs()
        copyAssetDir(reactApplicationContext, modelName, outDir)
        return outDir
    }

    private fun copyAssetDir(context: Context, assetPath: String, outDir: File) {
        val assets = context.assets.list(assetPath) ?: return
        if (assets.isEmpty()) {
            val outFile = outDir
            context.assets.open(assetPath).use { input ->
                FileOutputStream(outFile).use { output -> input.copyTo(output) }
            }
        } else {
            outDir.mkdirs()
            for (asset in assets) {
                copyAssetDir(context, "$assetPath/$asset", File(outDir, asset))
            }
        }
    }

    private fun sendEvent(eventName: String, text: String) {
        val params = Arguments.createMap().apply { putString("text", text) }
        reactApplicationContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }

    @ReactMethod fun addListener(eventName: String) {}
    @ReactMethod fun removeListeners(count: Int) {}

    override fun onCatalystInstanceDestroy() {
        scope.cancel()
        recognizer?.close()
        model?.close()
    }
}
