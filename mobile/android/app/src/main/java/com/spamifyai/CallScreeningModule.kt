package com.spamifyai

import android.telecom.Call
import android.telecom.CallScreeningService
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule

/**
 * CallScreeningModule — React Native bridge module for CallScreeningService.
 *
 * Phase 1 implementation:
 *  - Registers/unregisters as the device's CallScreeningService role
 *  - Emits JS events: onIncomingCall, onCallEnded
 *
 * Requires: ANSWER_PHONE_CALLS, READ_CALL_LOG, READ_CONTACTS permissions.
 */
class CallScreeningModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName() = "CallScreeningModule"

    @ReactMethod
    fun enable(promise: Promise) {
        try {
            // TODO Phase 1: Request ROLE_CALL_SCREENING via RoleManager
            // val roleManager = reactApplicationContext.getSystemService(RoleManager::class.java)
            // val intent = roleManager.createRequestRoleIntent(RoleManager.ROLE_CALL_SCREENING)
            // currentActivity?.startActivityForResult(intent, REQUEST_ROLE_CODE)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("ENABLE_ERROR", e.message)
        }
    }

    @ReactMethod
    fun disable(promise: Promise) {
        promise.resolve(true)
    }

    @ReactMethod
    fun answerCall(promise: Promise) {
        // TODO Phase 1: Invoke CallScreeningService.respondToCall(allowCall = true)
        promise.resolve(null)
    }

    @ReactMethod
    fun rejectCall(promise: Promise) {
        // TODO Phase 1: Invoke CallScreeningService.respondToCall(rejectCall = true)
        promise.resolve(null)
    }

    /** Simulates an unknown caller AI screening session (debug builds only). */
    @ReactMethod
    fun sendTestCall(phoneNumber: String?, promise: Promise) {
        if (!BuildConfig.DEBUG) {
            promise.reject("DEV_ONLY", "Test calls are only available in debug builds")
            return
        }
        try {
            val number = phoneNumber?.takeIf { it.isNotBlank() }
                ?: DebugTestCallReceiver.DEFAULT_NUMBER
            SpamifyForegroundService.startAiCall(reactApplicationContext, number)
            promise.resolve(number)
        } catch (e: Exception) {
            promise.reject("TEST_CALL_ERROR", e.message, e)
        }
    }

    private fun sendEvent(eventName: String, params: WritableMap?) {
        reactApplicationContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit(eventName, params)
    }

    @ReactMethod
    fun addListener(eventName: String) {}

    @ReactMethod
    fun removeListeners(count: Int) {}
}
