package com.spamifyai

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat

/**
 * NotificationHelper — sends user-facing notifications from native layer.
 *
 * Notification types:
 *   - CALL_SCREENED     : "AI screened a call from +91..."
 *   - SPAM_BLOCKED      : "Blocked spam call from ..."
 *   - IMPORTANT_CALL    : "Important call — may want to answer"
 *   - TRIAL_EXHAUSTED   : "Free limit reached — upgrade"
 */
object NotificationHelper {

    private const val CHANNEL_CALLS  = "spamify_calls"
    private const val CHANNEL_ALERTS = "spamify_alerts"

    fun showCallScreenedNotification(context: Context, number: String, category: String, action: String) {
        val emoji = when (category) {
            "scam"        -> "🚫"
            "promotional" -> "📢"
            "emergency"   -> "🚨"
            "delivery"    -> "📦"
            "banking"     -> "🏦"
            "personal"    -> "👤"
            else          -> "🛡"
        }
        val title = "$emoji Call Screened: $number"
        val body  = "Category: ${category.replaceFirstChar { it.uppercase() }} • Action: $action"
        sendNotification(context, CHANNEL_CALLS, number.hashCode(), title, body)
    }

    fun showTrialExhaustedNotification(context: Context, number: String) {
        sendNotification(
            context, CHANNEL_ALERTS, 9001,
            "Free screenings used up",
            "Missed a call from $number. Upgrade to keep AI protection."
        )
    }

    fun showImportantCallNotification(context: Context, number: String, summary: String) {
        sendNotification(
            context, CHANNEL_ALERTS, number.hashCode() + 1,
            "⚡ Important Call: $number",
            summary.ifBlank { "Tap to review" }
        )
    }

    private fun sendNotification(
        context: Context,
        channelId: String,
        notifId: Int,
        title: String,
        body: String,
    ) {
        ensureChannel(context, channelId)
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
        val pendingIntent = PendingIntent.getActivity(
            context, notifId, launchIntent, PendingIntent.FLAG_IMMUTABLE
        )
        val notif = NotificationCompat.Builder(context, channelId)
            .setContentTitle(title)
            .setContentText(body)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .build()
        manager.notify(notifId, notif)
    }

    private fun ensureChannel(context: Context, channelId: String) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (manager.getNotificationChannel(channelId) != null) return
            val (name, importance) = when (channelId) {
                CHANNEL_CALLS  -> "Screened Calls" to NotificationManager.IMPORTANCE_DEFAULT
                else           -> "Alerts" to NotificationManager.IMPORTANCE_HIGH
            }
            manager.createNotificationChannel(NotificationChannel(channelId, name, importance))
        }
    }
}
