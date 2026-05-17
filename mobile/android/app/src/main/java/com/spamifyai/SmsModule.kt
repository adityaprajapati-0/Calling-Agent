package com.spamifyai

import android.Manifest
import android.content.pm.PackageManager
import android.database.Cursor
import android.net.Uri
import android.provider.Telephony
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.*
import kotlinx.coroutines.*

/**
 * SmsModule — inbox scan + AI/threat classification for SMS.
 */
class SmsModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    override fun getName() = "SmsModule"

    @ReactMethod
    fun hasSmsPermission(promise: Promise) {
        val granted = ContextCompat.checkSelfPermission(
            reactApplicationContext,
            Manifest.permission.READ_SMS,
        ) == PackageManager.PERMISSION_GRANTED
        promise.resolve(granted)
    }

    @ReactMethod
    fun loadInbox(limit: Int, promise: Promise) {
        if (!hasReadSms()) {
            promise.reject("NO_PERMISSION", "READ_SMS not granted")
            return
        }
        scope.launch {
            try {
                val rows = readInbox(limit.coerceIn(1, 200))
                val arr = Arguments.createArray()
                rows.forEach { arr.pushMap(it) }
                withContext(Dispatchers.Main) { promise.resolve(arr) }
            } catch (e: Exception) {
                withContext(Dispatchers.Main) { promise.reject("SMS_LOAD_ERROR", e.message, e) }
            }
        }
    }

    @ReactMethod
    fun classifyMessage(sender: String, body: String, promise: Promise) {
        scope.launch {
            try {
                val result = SmsClassifier.classify(reactApplicationContext, sender, body)
                withContext(Dispatchers.Main) { promise.resolve(result.toWritableMap(sender, body)) }
            } catch (e: Exception) {
                withContext(Dispatchers.Main) { promise.reject("CLASSIFY_ERROR", e.message, e) }
            }
        }
    }

    @ReactMethod
    fun scanInbox(limit: Int, promise: Promise) {
        if (!hasReadSms()) {
            promise.reject("NO_PERMISSION", "READ_SMS not granted")
            return
        }
        scope.launch {
            try {
                val rows = readInbox(limit.coerceIn(1, 200))
                val arr = Arguments.createArray()
                for (row in rows) {
                    val sender = row.getString("sender") ?: ""
                    val body = row.getString("body") ?: ""
                    val classified = SmsClassifier.classify(reactApplicationContext, sender, body)
                    val merged = classified.toWritableMap(sender, body)
                    merged.putString("id", row.getString("id"))
                    merged.putDouble("date", row.getDouble("date"))
                    arr.pushMap(merged)
                }
                withContext(Dispatchers.Main) { promise.resolve(arr) }
            } catch (e: Exception) {
                withContext(Dispatchers.Main) { promise.reject("SCAN_ERROR", e.message, e) }
            }
        }
    }

    private fun hasReadSms(): Boolean =
        ContextCompat.checkSelfPermission(
            reactApplicationContext,
            Manifest.permission.READ_SMS,
        ) == PackageManager.PERMISSION_GRANTED

    private fun readInbox(limit: Int): List<WritableMap> {
        val uri = Telephony.Sms.Inbox.CONTENT_URI
        val projection = arrayOf(
            Telephony.Sms._ID,
            Telephony.Sms.ADDRESS,
            Telephony.Sms.BODY,
            Telephony.Sms.DATE,
        )
        val sort = "${Telephony.Sms.DATE} DESC"
        val list = mutableListOf<WritableMap>()
        val cursor: Cursor? = reactApplicationContext.contentResolver.query(
            uri, projection, null, null, sort,
        )
        cursor?.use {
            var count = 0
            while (it.moveToNext() && count < limit) {
                val map = Arguments.createMap().apply {
                    putString("id", it.getString(0))
                    putString("sender", it.getString(1) ?: "")
                    putString("body", it.getString(2) ?: "")
                    putDouble("date", it.getLong(3).toDouble())
                }
                list.add(map)
                count++
            }
        }
        return list
    }

    private fun SmsClassifier.SmsResult.toWritableMap(sender: String, body: String): WritableMap =
        Arguments.createMap().apply {
            putString("sender", sender)
            putString("body", body)
            putString("threatType", threatType)
            putString("contentCategory", contentCategory)
            putString("senderChannel", senderChannel)
            putString("suffix", suffix)
            putString("suffixLabel", suffixLabel)
            putDouble("riskScore", riskScore.toDouble())
            putDouble("confidence", confidence.toDouble())
            val flagsArr = Arguments.createArray()
            flags.forEach { flagsArr.pushString(it) }
            putArray("flags", flagsArr)
            putString("displayHeader", formatDisplayHeader(sender, suffix))
        }

    private fun formatDisplayHeader(sender: String, suffix: String?): String {
        if (suffix.isNullOrBlank()) return sender
        return if (sender.uppercase().endsWith("-$suffix")) sender else "$sender-$suffix"
    }

    @ReactMethod fun addListener(eventName: String) {}
    @ReactMethod fun removeListeners(count: Int) {}

    override fun onCatalystInstanceDestroy() {
        scope.cancel()
    }
}
