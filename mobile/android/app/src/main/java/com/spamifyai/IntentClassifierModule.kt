package com.spamifyai

import com.facebook.react.bridge.*
import kotlinx.coroutines.*
import org.tensorflow.lite.Interpreter
import java.io.FileInputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.MappedByteBuffer
import java.nio.channels.FileChannel

/**
 * IntentClassifierModule — TFLite DistilBERT int8 call intent classifier.
 *
 * Model file: assets/intent_classifier.tflite
 * Vocab file: assets/vocab.txt
 *
 * Input:  [1 x MAX_SEQ_LEN] int32 token IDs
 * Output: [1 x NUM_CLASSES] float32 softmax probabilities
 *
 * Classes (0-indexed, must match training order):
 *   0=scam, 1=promotional, 2=banking, 3=delivery,
 *   4=emergency, 5=personal, 6=important, 7=unknown
 *
 * Target: classification < 300ms on mid-range device.
 */
class IntentClassifierModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val MODEL_FILE   = "intent_classifier.tflite"
        private const val VOCAB_FILE   = "vocab.txt"
        private const val MAX_SEQ_LEN  = 64
        private const val NUM_CLASSES  = 8
        private val LABELS = arrayOf(
            "scam", "promotional", "banking", "delivery",
            "emergency", "personal", "important", "unknown"
        )
        private const val CONFIDENCE_THRESHOLD = 0.72f
    }

    private var interpreter: Interpreter? = null
    private var vocab: Map<String, Int> = emptyMap()
    private val scope = CoroutineScope(Dispatchers.Default + SupervisorJob())

    override fun getName() = "IntentClassifierModule"

    @ReactMethod
    fun loadModel(promise: Promise) {
        scope.launch {
            try {
                val model = loadModelBuffer()
                val options = Interpreter.Options().apply {
                    setNumThreads(2)
                    setUseXNNPACK(true)
                }
                interpreter = Interpreter(model, options)
                vocab = loadVocab()
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("MODEL_LOAD_ERROR", e.message)
            }
        }
    }

    @ReactMethod
    fun classify(transcript: String, promise: Promise) {
        val tflite = interpreter ?: run {
            promise.reject("NOT_INITIALIZED", "Call loadModel() first")
            return
        }

        scope.launch {
            try {
                val startMs = System.currentTimeMillis()
                val tokenIds = tokenize(transcript)
                val inputBuffer = ByteBuffer.allocateDirect(MAX_SEQ_LEN * 4)
                    .order(ByteOrder.nativeOrder())
                tokenIds.forEach { inputBuffer.putInt(it) }
                inputBuffer.rewind()

                val outputBuffer = Array(1) { FloatArray(NUM_CLASSES) }
                tflite.run(inputBuffer, outputBuffer)

                val probs = outputBuffer[0]
                val maxIdx = probs.indices.maxByOrNull { probs[it] } ?: 7
                val confidence = probs[maxIdx]
                val latencyMs = System.currentTimeMillis() - startMs

                val result = Arguments.createMap().apply {
                    putString("category",    LABELS[maxIdx])
                    putDouble("confidence",  confidence.toDouble())
                    putInt("latency_ms",     latencyMs.toInt())
                    putBoolean("needs_cloud_escalation", confidence < CONFIDENCE_THRESHOLD)
                    val probsMap = Arguments.createMap()
                    LABELS.forEachIndexed { i, label -> probsMap.putDouble(label, probs[i].toDouble()) }
                    putMap("probabilities", probsMap)
                }
                promise.resolve(result)
            } catch (e: Exception) {
                promise.reject("CLASSIFY_ERROR", e.message)
            }
        }
    }

    private fun tokenize(text: String): IntArray {
        val tokens = mutableListOf<Int>()
        tokens.add(vocab["[CLS]"] ?: 101)
        val words = text.lowercase().split(Regex("\\s+"))
        for (word in words) {
            if (tokens.size >= MAX_SEQ_LEN - 1) break
            tokens.add(vocab[word] ?: vocab["[UNK]"] ?: 100)
        }
        tokens.add(vocab["[SEP]"] ?: 102)
        while (tokens.size < MAX_SEQ_LEN) tokens.add(0)
        return tokens.take(MAX_SEQ_LEN).toIntArray()
    }

    private fun loadModelBuffer(): MappedByteBuffer {
        val assetManager = reactApplicationContext.assets
        val fd = assetManager.openFd(MODEL_FILE)
        return FileInputStream(fd.fileDescriptor).channel.map(
            FileChannel.MapMode.READ_ONLY,
            fd.startOffset,
            fd.declaredLength
        )
    }

    private fun loadVocab(): Map<String, Int> {
        val map = mutableMapOf<String, Int>()
        reactApplicationContext.assets.open(VOCAB_FILE).bufferedReader().useLines { lines ->
            lines.forEachIndexed { idx, line -> map[line.trim()] = idx }
        }
        return map
    }

    @ReactMethod
    fun release(promise: Promise) {
        interpreter?.close()
        interpreter = null
        promise.resolve(true)
    }

    @ReactMethod fun addListener(eventName: String) {}
    @ReactMethod fun removeListeners(count: Int) {}

    override fun onCatalystInstanceDestroy() {
        scope.cancel()
        interpreter?.close()
    }
}
