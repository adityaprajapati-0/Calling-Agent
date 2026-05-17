package com.spamifyai

import android.telecom.Call
import android.telecom.CallScreeningService
import android.telecom.Connection
import android.util.Log
import kotlinx.coroutines.*

/**
 * SpamifyCallScreeningService — core Android telephony entry point.
 *
 * Android calls onScreenCall() for every incoming call before it rings.
 * We have ~5 seconds to respond or Android auto-allows the call.
 *
 * Flow:
 *  1. Check if number is a known contact → allow immediately
 *  2. Check local spam cache → block immediately
 *  3. Unknown number → respondToCall(SCREEN_CALL_VIA_REMOTE_SERVICE) to suppress ring
 *  4. Launch AI session in SpamifyForegroundService:
 *       TTS greeting → AudioCapture → Vosk STT → TFLite classify → decision
 *
 * Requires: ROLE_CALL_SCREENING (Android 10+)
 */
class SpamifyCallScreeningService : CallScreeningService() {

    companion object {
        private const val TAG = "SpamifyCSS"
        const val ACTION_AI_DECISION = "com.spamifyai.AI_DECISION"
        const val EXTRA_CALL_ID     = "call_id"
        const val EXTRA_ACTION      = "action"      // block|forward|notify|continue_ai
        const val EXTRA_CATEGORY    = "category"
        const val EXTRA_CONFIDENCE  = "confidence"
    }

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    override fun onScreenCall(callDetails: Call.Details) {
        val number = callDetails.handle?.schemeSpecificPart ?: run {
            allowCall(callDetails)
            return
        }

        Log.d(TAG, "Screening call from: $number")

        scope.launch {
            try {
                val contactsHelper = ContactsHelper(applicationContext)
                val spamCache      = SpamCacheManager.getInstance(applicationContext)

                when {
                    contactsHelper.isKnownContact(number) -> {
                        Log.d(TAG, "Known contact → allow: $number")
                        allowCall(callDetails)
                    }

                    spamCache.isBlocked(number) -> {
                        Log.d(TAG, "Spam cache hit → block: $number")
                        blockCall(callDetails)
                        notifyRN(number, "block", "scam", 0.99f)
                    }

                    DeviceFingerprintManager.getInstance(applicationContext)
                            .isTrialExhausted() -> {
                        Log.d(TAG, "Trial exhausted → allow + notify: $number")
                        allowWithNotification(callDetails, number)
                    }

                    else -> {
                        Log.d(TAG, "Unknown → start AI session: $number")
                        startAiSession(callDetails, number)
                    }
                }
            } catch (e: Exception) {
                Log.e(TAG, "Screening error", e)
                allowCall(callDetails)
            }
        }
    }

    private fun startAiSession(callDetails: Call.Details, number: String) {
        val response = CallResponse.Builder()
            .setDisallowCall(false)
            .setRejectCall(false)
            .setSkipCallLog(false)
            .setSkipNotification(true)
            .build()
        respondToCall(callDetails, response)

        SpamifyForegroundService.startAiCall(applicationContext, number)
    }

    private fun allowCall(callDetails: Call.Details) {
        respondToCall(callDetails, CallResponse.Builder().build())
    }

    private fun blockCall(callDetails: Call.Details) {
        val response = CallResponse.Builder()
            .setDisallowCall(true)
            .setRejectCall(true)
            .setSkipCallLog(false)
            .setSkipNotification(false)
            .build()
        respondToCall(callDetails, response)
    }

    private fun allowWithNotification(callDetails: Call.Details, number: String) {
        respondToCall(callDetails, CallResponse.Builder().build())
        NotificationHelper.showTrialExhaustedNotification(applicationContext, number)
    }

    private fun notifyRN(number: String, action: String, category: String, confidence: Float) {
        CallEventBroadcaster.emit(applicationContext, number, action, category, confidence)
    }

    override fun onDestroy() {
        super.onDestroy()
        scope.cancel()
    }
}
