package com.spamifyai

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * BootReceiver — restarts SpamifyForegroundService after device reboot.
 *
 * Requires: RECEIVE_BOOT_COMPLETED permission.
 * Registered in AndroidManifest with BOOT_COMPLETED intent filter.
 */
class BootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED) {
            Log.d("BootReceiver", "Device booted — restarting AI screening service")
            SpamifyForegroundService.startScreeningMode(context)
        }
    }
}
