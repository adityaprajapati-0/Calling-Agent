package com.spamifyai

import android.content.Context
import android.content.SharedPreferences
import android.provider.Settings
import android.util.Log
import com.google.android.play.core.integrity.IntegrityManagerFactory
import com.google.android.play.core.integrity.IntegrityTokenRequest
import kotlinx.coroutines.*
import java.security.MessageDigest
import java.util.UUID

/**
 * DeviceFingerprintManager — one free trial per device enforcement.
 *
 * Fingerprint:
 *   SHA256( androidId + "::" + deviceModel + "::" + installUUID )
 *
 * Tracks:
 *   - ai_calls_used   — incremented after each AI-screened call
 *   - free_limit      — default 20 (overridable from backend)
 *   - trial_exhausted — true when used >= limit
 *
 * Play Integrity:
 *   Detects rooted devices, emulators, and tampered APKs.
 *   Non-blocking — degrades gracefully if Integrity API unavailable.
 *
 * All values persisted in encrypted SharedPreferences (EncryptedSharedPreferences
 * recommended for production; standard prefs used here for simplicity).
 */
class DeviceFingerprintManager private constructor(private val context: Context) {

    companion object {
        private const val TAG          = "DeviceFingerprint"
        private const val PREFS_NAME   = "spamify_device"
        private const val KEY_UUID     = "install_uuid"
        private const val KEY_CALLS    = "ai_calls_used"
        private const val KEY_LIMIT    = "free_limit"
        private const val KEY_EXHAUSTED= "trial_exhausted"

        @Volatile private var instance: DeviceFingerprintManager? = null

        fun getInstance(context: Context): DeviceFingerprintManager =
            instance ?: synchronized(this) {
                instance ?: DeviceFingerprintManager(context.applicationContext).also { instance = it }
            }
    }

    private val prefs: SharedPreferences =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun getFingerprint(): String {
        val androidId = Settings.Secure.getString(
            context.contentResolver, Settings.Secure.ANDROID_ID
        ) ?: "unknown"
        val model = "${android.os.Build.MANUFACTURER}/${android.os.Build.MODEL}"
        val uuid  = getOrCreateInstallUUID()
        return sha256("$androidId::$model::$uuid")
    }

    fun getInstallUUID(): String = getOrCreateInstallUUID()

    fun getAiCallsUsed(): Int  = prefs.getInt(KEY_CALLS, 0)
    fun getFreeLimit(): Int    = prefs.getInt(KEY_LIMIT, 20)
    fun isTrialExhausted(): Boolean = prefs.getBoolean(KEY_EXHAUSTED, false)

    fun setFreeLimit(limit: Int) {
        prefs.edit().putInt(KEY_LIMIT, limit).apply()
        updateExhaustedFlag()
    }

    fun incrementAiCallUsage() {
        val next = getAiCallsUsed() + 1
        prefs.edit().putInt(KEY_CALLS, next).apply()
        updateExhaustedFlag()
        Log.d(TAG, "AI calls used: $next / ${getFreeLimit()}")
    }

    fun resetForPremium() {
        prefs.edit()
            .putBoolean(KEY_EXHAUSTED, false)
            .apply()
    }

    private fun updateExhaustedFlag() {
        val exhausted = getAiCallsUsed() >= getFreeLimit()
        prefs.edit().putBoolean(KEY_EXHAUSTED, exhausted).apply()
    }

    private fun getOrCreateInstallUUID(): String {
        var uuid = prefs.getString(KEY_UUID, null)
        if (uuid == null) {
            uuid = UUID.randomUUID().toString()
            prefs.edit().putString(KEY_UUID, uuid).apply()
        }
        return uuid
    }

    private fun sha256(input: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
        val bytes  = digest.digest(input.toByteArray(Charsets.UTF_8))
        return bytes.joinToString("") { "%02x".format(it) }
    }

    /**
     * Request a Play Integrity token. Non-blocking — caller decides what to do with it.
     * Token should be sent to backend for server-side verification.
     *
     * https://developer.android.com/google/play/integrity/verdict
     */
    fun requestIntegrityToken(
        nonce: String,
        onSuccess: (token: String) -> Unit,
        onFailure: (msg: String) -> Unit,
    ) {
        try {
            val integrityManager = IntegrityManagerFactory.create(context)
            val request = IntegrityTokenRequest.builder()
                .setNonce(nonce)
                .build()

            integrityManager.requestIntegrityToken(request)
                .addOnSuccessListener { response ->
                    val token = response.token()
                    Log.d(TAG, "Integrity token obtained")
                    onSuccess(token)
                }
                .addOnFailureListener { e ->
                    Log.w(TAG, "Integrity token failed: ${e.message}")
                    onFailure(e.message ?: "Unknown error")
                }
        } catch (e: Exception) {
            Log.w(TAG, "Play Integrity API unavailable", e)
            onFailure("Play Integrity unavailable: ${e.message}")
        }
    }
}
