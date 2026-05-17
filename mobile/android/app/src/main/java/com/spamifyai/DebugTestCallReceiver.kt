package com.spamifyai

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * Debug-only entry point for simulating an unknown incoming call's AI session.
 *
 * adb shell am broadcast -a com.spamifyai.SEND_TEST_CALL --es number "+919876543210"
 */
class DebugTestCallReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        if (!BuildConfig.DEBUG) return
        val number = intent?.getStringExtra(EXTRA_NUMBER) ?: DEFAULT_NUMBER
        Log.d(TAG, "Starting test AI session for $number")
        SpamifyForegroundService.startAiCall(context.applicationContext, number)
    }

    companion object {
        private const val TAG = "DebugTestCall"
        const val ACTION = "com.spamifyai.SEND_TEST_CALL"
        const val EXTRA_NUMBER = "number"
        const val DEFAULT_NUMBER = "+919876543210"
    }
}
