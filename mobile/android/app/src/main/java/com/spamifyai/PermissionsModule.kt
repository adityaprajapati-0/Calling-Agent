package com.spamifyai

import android.Manifest
import android.app.role.RoleManager
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.telecom.TelecomManager
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.*

/**
 * PermissionsModule — step-by-step permission onboarding exposed to React Native.
 *
 * Onboarding order (presented one-at-a-time in UI):
 *   Step 1: READ_PHONE_STATE + READ_CALL_LOG
 *   Step 2: READ_CONTACTS
 *   Step 3: RECORD_AUDIO
 *   Step 4: POST_NOTIFICATIONS (Android 13+)
 *   Step 5: ROLE_CALL_SCREENING (system role — opens separate dialog)
 *
 * JS-exposed methods:
 *   checkAllPermissions()  → { granted: bool, missing: string[] }
 *   requestPermission(name) → void (RN handles result via PermissionsAndroid)
 *   isCallScreeningRole()  → bool
 *   requestCallScreeningRole() → void (opens system dialog)
 *   openAppSettings()      → void
 */
class PermissionsModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        val REQUIRED_PERMISSIONS = arrayOf(
            Manifest.permission.READ_PHONE_STATE,
            Manifest.permission.READ_CALL_LOG,
            Manifest.permission.READ_CONTACTS,
            Manifest.permission.RECORD_AUDIO,
        )

        val SMS_PERMISSIONS = arrayOf(
            Manifest.permission.READ_SMS,
        )
    }

    override fun getName() = "PermissionsModule"

    @ReactMethod
    fun checkAllPermissions(promise: Promise) {
        val missing = REQUIRED_PERMISSIONS.filter { perm ->
            ContextCompat.checkSelfPermission(reactApplicationContext, perm) !=
                PackageManager.PERMISSION_GRANTED
        }.map { it.substringAfterLast(".") }

        val result = Arguments.createMap().apply {
            putBoolean("granted", missing.isEmpty())
            val arr = Arguments.createArray()
            missing.forEach { arr.pushString(it) }
            putArray("missing", arr)
        }
        promise.resolve(result)
    }

    @ReactMethod
    fun isCallScreeningRole(promise: Promise) {
        val result = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val roleManager = reactApplicationContext
                .getSystemService(RoleManager::class.java)
            roleManager?.isRoleHeld(RoleManager.ROLE_CALL_SCREENING) ?: false
        } else {
            val tm = reactApplicationContext
                .getSystemService(android.content.Context.TELECOM_SERVICE) as? TelecomManager
            tm?.defaultDialerPackage == reactApplicationContext.packageName
        }
        promise.resolve(result)
    }

    @ReactMethod
    fun requestCallScreeningRole(promise: Promise) {
        val activity = currentActivity ?: run {
            promise.reject("NO_ACTIVITY", "No foreground activity")
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val roleManager = reactApplicationContext.getSystemService(RoleManager::class.java)
            val intent = roleManager?.createRequestRoleIntent(RoleManager.ROLE_CALL_SCREENING)
            if (intent != null) {
                activity.startActivityForResult(intent, 1001)
                promise.resolve(true)
            } else {
                promise.reject("NOT_SUPPORTED", "RoleManager not available")
            }
        } else {
            promise.reject("NOT_SUPPORTED", "Requires Android 10+")
        }
    }

    @ReactMethod
    fun openAppSettings(promise: Promise) {
        val intent = Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = android.net.Uri.fromParts("package", reactApplicationContext.packageName, null)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactApplicationContext.startActivity(intent)
        promise.resolve(true)
    }

    @ReactMethod
    fun isSmsPermissionGranted(promise: Promise) {
        val granted = ContextCompat.checkSelfPermission(
            reactApplicationContext,
            Manifest.permission.READ_SMS,
        ) == PackageManager.PERMISSION_GRANTED
        promise.resolve(granted)
    }

    @ReactMethod
    fun isNotificationPermissionGranted(promise: Promise) {
        val granted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                reactApplicationContext,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
        promise.resolve(granted)
    }
}
