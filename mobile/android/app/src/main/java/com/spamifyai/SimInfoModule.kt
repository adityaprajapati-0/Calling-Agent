package com.spamifyai

import android.content.Context
import android.os.Build
import android.telephony.SubscriptionInfo
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager
import com.facebook.react.bridge.*

/**
 * SimInfoModule — exposes SIM / dual SIM info to React Native.
 *
 * Methods exposed to JS:
 *   getSimSlots()       → Array of { slotIndex, subscriptionId, carrierName, countryCode, isEsim }
 *   getActiveSimCount() → number
 *   getDefaultCallSim() → { slotIndex, subscriptionId, carrierName } | null
 *
 * Requires: READ_PHONE_STATE permission.
 * On Android 5.1+: supports multiple SIM detection.
 */
class SimInfoModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName() = "SimInfoModule"

    @ReactMethod
    fun getSimSlots(promise: Promise) {
        try {
            val result = Arguments.createArray()
            val subscriptionManager = reactApplicationContext
                .getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager

            val subs: List<SubscriptionInfo> =
                subscriptionManager?.activeSubscriptionInfoList ?: emptyList()

            for (sub in subs) {
                val item = Arguments.createMap().apply {
                    putInt("slotIndex",       sub.simSlotIndex)
                    putInt("subscriptionId",  sub.subscriptionId)
                    putString("carrierName",  sub.carrierName?.toString() ?: "Unknown")
                    putString("displayName",  sub.displayName?.toString() ?: "SIM ${sub.simSlotIndex + 1}")
                    putString("countryCode",  sub.countryIso ?: "")
                    putString("number",       sub.number ?: "")
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        putBoolean("isEsim", sub.isEmbedded)
                    } else {
                        putBoolean("isEsim", false)
                    }
                }
                result.pushMap(item)
            }
            promise.resolve(result)
        } catch (e: SecurityException) {
            promise.reject("PERMISSION_DENIED", "READ_PHONE_STATE permission required")
        } catch (e: Exception) {
            promise.reject("SIM_ERROR", e.message)
        }
    }

    @ReactMethod
    fun getActiveSimCount(promise: Promise) {
        try {
            val tm = reactApplicationContext
                .getSystemService(Context.TELEPHONY_SERVICE) as? TelephonyManager
            val count = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val subscriptionManager = reactApplicationContext
                    .getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager
                subscriptionManager?.activeSubscriptionInfoCount ?: 1
            } else {
                1
            }
            promise.resolve(count)
        } catch (e: Exception) {
            promise.resolve(1)
        }
    }

    @ReactMethod
    fun getDefaultCallSim(promise: Promise) {
        try {
            val subscriptionManager = reactApplicationContext
                .getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as? SubscriptionManager

            val defaultSubId = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                SubscriptionManager.getDefaultVoiceSubscriptionId()
            } else {
                SubscriptionManager.getDefaultSubscriptionId()
            }

            val subInfo = subscriptionManager?.getActiveSubscriptionInfo(defaultSubId)
            if (subInfo != null) {
                val result = Arguments.createMap().apply {
                    putInt("slotIndex",      subInfo.simSlotIndex)
                    putInt("subscriptionId", subInfo.subscriptionId)
                    putString("carrierName", subInfo.carrierName?.toString() ?: "Unknown")
                }
                promise.resolve(result)
            } else {
                promise.resolve(null)
            }
        } catch (e: Exception) {
            promise.resolve(null)
        }
    }
}
