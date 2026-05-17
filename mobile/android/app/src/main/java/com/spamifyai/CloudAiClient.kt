package com.spamifyai

import android.content.Context
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets

/**
 * CloudAiClient — sends transcript to backend /api/v1/ai/classify for Gemma classification.
 *
 * Only called when:
 *   - local TFLite confidence < 0.72
 *   - emergency detected
 *   - unknown intent after 3 turns
 *
 * Uses HttpURLConnection (no okhttp dependency) to keep APK small.
 * JWT token read from SharedPreferences (set during login by RN layer).
 *
 * Never sends raw audio — transcript text only.
 */
class CloudAiClient private constructor(private val context: Context) {

    companion object {
        private const val TAG        = "CloudAiClient"
        private const val PREFS_AUTH = "spamify_auth"
        private const val KEY_TOKEN  = "access_token"
        private const val TIMEOUT_MS = 3_000

        @Volatile private var instance: CloudAiClient? = null

        fun getInstance(context: Context): CloudAiClient =
            instance ?: synchronized(this) {
                instance ?: CloudAiClient(context.applicationContext).also { instance = it }
            }
    }

    data class CloudResult(
        val category:          String,
        val confidence:        Float,
        val action:            String,
        val summary:           String,
        val suggestedResponse: String?,
    )

    private val baseUrl: String get() {
        val prefs = context.getSharedPreferences("spamify_config", Context.MODE_PRIVATE)
        return prefs.getString("api_base_url", "https://api.spamify.ai/api/v1") ?: "https://api.spamify.ai/api/v1"
    }

    suspend fun classify(callerNumber: String, transcript: String): CloudResult =
        withContext(Dispatchers.IO) {
            try {
                val token = getAccessToken()
                val url   = URL("$baseUrl/ai/classify")
                val conn  = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    setRequestProperty("Content-Type", "application/json")
                    setRequestProperty("Authorization", "Bearer $token")
                    connectTimeout = TIMEOUT_MS
                    readTimeout    = TIMEOUT_MS
                    doOutput = true
                }

                val body = JSONObject().apply {
                    put("caller_number", callerNumber)
                    put("transcript",    transcript)
                }.toString()

                conn.outputStream.write(body.toByteArray(StandardCharsets.UTF_8))

                val responseCode = conn.responseCode
                if (responseCode != 200) {
                    Log.w(TAG, "Cloud AI returned $responseCode")
                    return@withContext fallbackResult()
                }

                val response = conn.inputStream.bufferedReader().readText()
                val json     = JSONObject(response)
                CloudResult(
                    category          = json.optString("category",          "unknown"),
                    confidence        = json.optDouble("confidence",         0.5).toFloat(),
                    action            = json.optString("action",            "notify_user"),
                    summary           = json.optString("ai_summary",        ""),
                    suggestedResponse = json.optString("suggested_response", null),
                )
            } catch (e: Exception) {
                Log.e(TAG, "Cloud classification failed", e)
                fallbackResult()
            }
        }

    private fun getAccessToken(): String =
        context.getSharedPreferences(PREFS_AUTH, Context.MODE_PRIVATE)
            .getString(KEY_TOKEN, "") ?: ""

    private fun fallbackResult() = CloudResult(
        category          = "unknown",
        confidence        = 0.0f,
        action            = "notify_user",
        summary           = "Cloud classification unavailable",
        suggestedResponse = null,
    )
}
