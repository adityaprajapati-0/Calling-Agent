package com.spamifyai

import com.facebook.react.bridge.*

/**
 * LocalDatabaseModule — React Native bridge to LocalCallStore (SQLCipher).
 *
 * Exposes encrypted local call DB operations to JS for:
 *   - History screen (offline-first data)
 *   - Background sync of unsynced calls to backend
 *   - Delete individual call records
 */
class LocalDatabaseModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    override fun getName() = "LocalDatabaseModule"

    private val store by lazy {
        LocalCallStore.getInstance(reactApplicationContext)
    }

    @ReactMethod
    fun getRecentCalls(limit: Int, promise: Promise) {
        try {
            val calls = store.getRecentCalls(limit)
            val result = Arguments.createArray()
            calls.forEach { call ->
                val item = Arguments.createMap().apply {
                    putInt("id",               (call["id"] as? Int) ?: 0)
                    putString("number",         call["number"] as? String ?: "")
                    putString("transcript",     call["transcript"] as? String ?: "")
                    putString("category",       call["category"] as? String ?: "unknown")
                    putDouble("confidence",     (call["confidence"] as? Double) ?: 0.0)
                    putString("action",         call["action"] as? String ?: "")
                    putBoolean("synced",        (call["synced"] as? Boolean) ?: false)
                    putDouble("created_at",     (call["created_at"] as? Long)?.toDouble() ?: 0.0)
                }
                result.pushMap(item)
            }
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("DB_ERROR", e.message)
        }
    }

    @ReactMethod
    fun deleteCall(id: Int, promise: Promise) {
        try {
            val success = store.deleteCall(id)
            promise.resolve(success)
        } catch (e: Exception) {
            promise.reject("DB_ERROR", e.message)
        }
    }

    @ReactMethod
    fun getUnsyncedCalls(promise: Promise) {
        try {
            val calls = store.getUnsyncedCalls()
            val result = Arguments.createArray()
            calls.forEach { call ->
                val item = Arguments.createMap().apply {
                    putInt("id",           (call["id"] as? Int) ?: 0)
                    putString("number",     call["number"] as? String ?: "")
                    putString("transcript", call["transcript"] as? String ?: "")
                    putString("category",   call["category"] as? String ?: "unknown")
                    putDouble("confidence", (call["confidence"] as? Double) ?: 0.0)
                    putString("action",     call["action"] as? String ?: "")
                }
                result.pushMap(item)
            }
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("DB_ERROR", e.message)
        }
    }

    @ReactMethod
    fun markSynced(id: Int, promise: Promise) {
        try {
            store.markSynced(id)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("DB_ERROR", e.message)
        }
    }

    @ReactMethod
    fun saveCall(
        number: String,
        transcript: String,
        category: String,
        confidence: Double,
        action: String,
        promise: Promise,
    ) {
        try {
            val id = store.saveCall(number, transcript, category, confidence.toFloat(), action)
            promise.resolve(id.toInt())
        } catch (e: Exception) {
            promise.reject("DB_ERROR", e.message)
        }
    }
}
