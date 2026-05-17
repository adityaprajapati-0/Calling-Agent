package com.spamifyai

import android.content.Context
import android.content.Intent
import android.os.Bundle
import com.facebook.react.ReactApplication
import com.facebook.react.bridge.Arguments
import com.facebook.react.modules.core.DeviceEventManagerModule

/**
 * CallEventBroadcaster — emits call screening results to the React Native layer.
 *
 * Used by native services (SpamifyForegroundService, SpamifyCallScreeningService)
 * to push events to JS without holding a reference to the RN bridge.
 *
 * JS event: "onCallScreeningResult"
 * Payload:  { number, action, category, confidence, timestamp }
 */
object CallEventBroadcaster {

    const val EVENT_NAME = "onCallScreeningResult"

    fun emit(
        context: Context,
        number: String,
        action: String,
        category: String,
        confidence: Float,
    ) {
        try {
            val reactContext = (context.applicationContext as? ReactApplication)
                ?.reactNativeHost
                ?.reactInstanceManager
                ?.currentReactContext
                ?: return

            val params = Arguments.createMap().apply {
                putString("number",     number)
                putString("action",     action)
                putString("category",   category)
                putDouble("confidence", confidence.toDouble())
                putDouble("timestamp",  System.currentTimeMillis().toDouble())
            }

            reactContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit(EVENT_NAME, params)
        } catch (e: Exception) {
            /* RN bridge may not be ready — also send local broadcast as fallback */
            val broadcastIntent = Intent("com.spamifyai.CALL_RESULT").apply {
                putExtra("number",     number)
                putExtra("action",     action)
                putExtra("category",   category)
                putExtra("confidence", confidence)
            }
            context.sendBroadcast(broadcastIntent)
        }
    }
}
