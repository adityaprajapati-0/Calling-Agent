package com.spamifyai

import android.util.Log
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * SpamifyFirebaseMessagingService — handles FCM push notifications.
 *
 * Notification types dispatched from backend:
 *   - "spam_sync"    : new spam numbers available, trigger local cache update
 *   - "call_result"  : cloud AI result ready for a pending call
 *   - "plan_updated" : subscription status changed
 *
 * Token is registered with backend via POST /api/v1/users/me
 * { device_token: "<fcm_token>" }
 */
class SpamifyFirebaseMessagingService : FirebaseMessagingService() {

    companion object {
        private const val TAG = "SpamifyFCM"
    }

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        Log.d(TAG, "FCM token refreshed")
        FcmTokenManager.saveToken(applicationContext, token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        val data = message.data
        Log.d(TAG, "FCM received: type=${data["type"]}")

        when (data["type"]) {
            "spam_sync" -> {
                val numbers = data["numbers"]?.split(",") ?: return
                SpamCacheManager.getInstance(applicationContext).addNumbers(numbers)
                Log.d(TAG, "Spam cache synced: ${numbers.size} numbers")
            }

            "call_result" -> {
                val number     = data["number"]     ?: return
                val action     = data["action"]     ?: "notify_user"
                val category   = data["category"]   ?: "unknown"
                val confidence = data["confidence"]?.toFloatOrNull() ?: 0.5f
                CallEventBroadcaster.emit(applicationContext, number, action, category, confidence)
            }

            "plan_updated" -> {
                val plan = data["plan"] ?: return
                Log.d(TAG, "Plan updated via FCM: $plan")
                if (plan == "premium") {
                    DeviceFingerprintManager.getInstance(applicationContext).resetForPremium()
                }
            }

            else -> {
                val notification = message.notification
                if (notification != null) {
                    NotificationHelper.showCallScreenedNotification(
                        applicationContext,
                        data["number"] ?: "Unknown",
                        data["category"] ?: "unknown",
                        data["action"] ?: "notify_user"
                    )
                }
            }
        }
    }
}
