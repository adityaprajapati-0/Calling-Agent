package com.spamifyai

import android.content.Context
import android.util.Log
import org.tensorflow.lite.Interpreter
import java.io.FileInputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.MappedByteBuffer
import java.nio.channels.FileChannel

/**
 * SpamifyIntentClassifier — singleton TFLite inference engine.
 *
 * Model:  assets/intent_classifier.tflite  (DistilBERT int8-quantized, ~25MB)
 * Vocab:  assets/vocab.txt                  (BERT wordpiece vocabulary)
 *
 * Input shape:  [1, MAX_SEQ_LEN=64]  int32 token IDs
 * Output shape: [1, 8]               float32 softmax probabilities
 *
 * Class mapping:
 *   0=scam  1=promotional  2=banking  3=delivery
 *   4=emergency  5=personal  6=important  7=unknown
 *
 * Decision thresholds:
 *   ≥ 0.85 → block  (scam / promotional)
 *   ≥ 0.72 → local decision confident
 *   < 0.72 → escalate to Gemma cloud AI
 *
 * Performance target: < 300ms on Snapdragon 680+
 */
class SpamifyIntentClassifier private constructor(context: Context) {

    companion object {
        private const val TAG              = "SpamifyClassifier"
        private const val MODEL_FILE       = "intent_classifier.tflite"
        private const val VOCAB_FILE       = "vocab.txt"
        private const val MAX_SEQ_LEN      = 64
        private const val NUM_CLASSES      = 8
        const val CONFIDENCE_THRESHOLD     = 0.72f
        const val AUTO_BLOCK_THRESHOLD     = 0.85f

        val LABELS = arrayOf(
            "scam", "promotional", "banking", "delivery",
            "emergency", "personal", "important", "unknown"
        )

        @Volatile private var instance: SpamifyIntentClassifier? = null

        fun getInstance(context: Context): SpamifyIntentClassifier =
            instance ?: synchronized(this) {
                instance ?: SpamifyIntentClassifier(context.applicationContext).also { instance = it }
            }

        val SCAM_KEYWORDS     = listOf("kyc", "otp", "verify", "blocked", "fraud", "police", "arrest",
                                        "income tax", "irs", "lottery", "winner", "prize")
        val PROMO_KEYWORDS    = listOf("offer", "discount", "sale", "free", "coupon", "credit card",
                                        "loan", "insurance", "scheme")
        val DELIVERY_KEYWORDS = listOf("delivery", "parcel", "package", "courier", "shipment",
                                        "amazon", "flipkart", "order")
        val EMERGENCY_KEYWORDS= listOf("accident", "hospital", "emergency", "urgent", "fire",
                                        "ambulance", "help", "danger")
        val BANKING_KEYWORDS  = listOf("bank", "account", "transfer", "neft", "upi", "atm",
                                        "debit", "credit", "password")
    }

    data class ClassificationResult(
        val category:           String,
        val confidence:         Float,
        val probabilities:      Map<String, Float>,
        val needsCloudEscalate: Boolean,
        val action:             String,
        val latencyMs:          Long,
    )

    private var interpreter: Interpreter? = null
    private var vocab: Map<String, Int> = emptyMap()

    init {
        try {
            val opts = Interpreter.Options().apply {
                numThreads = 2
                useXNNPACK = true
            }
            interpreter = Interpreter(loadModelBuffer(context), opts)
            vocab = loadVocab(context)
            Log.d(TAG, "TFLite model loaded")
        } catch (e: Exception) {
            Log.e(TAG, "Model load failed — using keyword fallback", e)
        }
    }

    fun classify(transcript: String): ClassificationResult {
        val start = System.currentTimeMillis()
        val t = transcript.lowercase()

        // 1. FAST KEYWORD/REGEX BYPASS PRE-CHECKS (Instantly classify when intent is clear)
        val fastCategory = when {
            EMERGENCY_KEYWORDS.any { t.contains(it) } -> "emergency"
            SCAM_KEYWORDS.any { t.contains(it) }      -> "scam"
            BANKING_KEYWORDS.any { t.contains(it) }   -> "banking"
            PROMO_KEYWORDS.any { t.contains(it) }     -> "promotional"
            DELIVERY_KEYWORDS.any { t.contains(it) }  -> "delivery"
            else                                      -> null
        }

        if (fastCategory != null) {
            val action = decideAction(fastCategory, 0.99f)
            val latency = System.currentTimeMillis() - start
            Log.d(TAG, "Fast keyword bypass category: $fastCategory -> action: $action in ${latency}ms")
            return ClassificationResult(
                category           = fastCategory,
                confidence         = 0.99f,
                probabilities      = LABELS.associateWith { if (it == fastCategory) 0.99f else 0.01f },
                needsCloudEscalate = false,
                action             = action,
                latencyMs          = latency
            )
        }

        val tflite = interpreter ?: return keywordFallback(transcript, System.currentTimeMillis() - start)

        return try {
            val tokenIds = tokenize(transcript)
            // Model uses float32 input (token IDs cast to float)
            val inputBuf = ByteBuffer.allocateDirect(MAX_SEQ_LEN * 4).order(ByteOrder.nativeOrder())
            tokenIds.forEach { inputBuf.putFloat(it.toFloat()) }
            inputBuf.rewind()

            val output = Array(1) { FloatArray(NUM_CLASSES) }
            tflite.run(inputBuf, output)

            val probs = output[0]
            val maxIdx = probs.indices.maxByOrNull { probs[it] } ?: (NUM_CLASSES - 1)
            val confidence = probs[maxIdx]
            val latency = System.currentTimeMillis() - start

            val probMap = LABELS.mapIndexed { i, label -> label to probs[i] }.toMap()
            val needsCloud = confidence < CONFIDENCE_THRESHOLD &&
                             LABELS[maxIdx] != "emergency"

            ClassificationResult(
                category           = LABELS[maxIdx],
                confidence         = confidence,
                probabilities      = probMap,
                needsCloudEscalate = needsCloud,
                action             = decideAction(LABELS[maxIdx], confidence),
                latencyMs          = latency,
            )
        } catch (e: Exception) {
            Log.e(TAG, "Inference failed", e)
            keywordFallback(transcript, System.currentTimeMillis() - start)
        }
    }

    private fun decideAction(category: String, confidence: Float): String = when {
        category == "emergency"                           -> "forward"
        category == "personal" && confidence >= 0.72f    -> "notify_user"
        category == "important" && confidence >= 0.72f   -> "notify_user"
        category in listOf("scam", "promotional", "banking") &&
            confidence >= AUTO_BLOCK_THRESHOLD            -> "block"
        confidence < CONFIDENCE_THRESHOLD                 -> "continue_ai"
        else                                              -> "notify_user"
    }

    private fun keywordFallback(transcript: String, latency: Long): ClassificationResult {
        val t = transcript.lowercase()
        val category = when {
            SCAM_KEYWORDS.any { t.contains(it) }     -> "scam"
            PROMO_KEYWORDS.any { t.contains(it) }    -> "promotional"
            DELIVERY_KEYWORDS.any { t.contains(it) } -> "delivery"
            EMERGENCY_KEYWORDS.any { t.contains(it)} -> "emergency"
            BANKING_KEYWORDS.any { t.contains(it) }  -> "banking"
            else                                      -> "unknown"
        }
        val confidence = if (category == "unknown") 0.3f else 0.6f
        return ClassificationResult(
            category           = category,
            confidence         = confidence,
            probabilities      = LABELS.associateWith { if (it == category) confidence else 0.05f },
            needsCloudEscalate = true,
            action             = if (category == "unknown") "continue_ai" else "notify_user",
            latencyMs          = latency,
        )
    }

    private fun tokenize(text: String): IntArray {
        val tokens = mutableListOf<Int>()
        tokens.add(vocab["[CLS]"] ?: 101)
        text.lowercase().split(Regex("\\s+")).forEach { word ->
            if (tokens.size < MAX_SEQ_LEN - 1) {
                tokens.add(vocab[word] ?: vocab["[UNK]"] ?: 100)
            }
        }
        tokens.add(vocab["[SEP]"] ?: 102)
        while (tokens.size < MAX_SEQ_LEN) tokens.add(0)
        return tokens.take(MAX_SEQ_LEN).toIntArray()
    }

    private fun loadModelBuffer(context: Context): MappedByteBuffer {
        val fd = context.assets.openFd(MODEL_FILE)
        return FileInputStream(fd.fileDescriptor).channel.map(
            FileChannel.MapMode.READ_ONLY, fd.startOffset, fd.declaredLength
        )
    }

    private fun loadVocab(context: Context): Map<String, Int> {
        val map = mutableMapOf<String, Int>()
        context.assets.open(VOCAB_FILE).bufferedReader().useLines { lines ->
            lines.forEachIndexed { i, line -> map[line.trim()] = i }
        }
        return map
    }

}
