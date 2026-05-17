package com.spamifyai

import android.content.ContentValues
import android.content.Context
import android.util.Log
import net.sqlcipher.database.SQLiteDatabase as CipherDB
import net.sqlcipher.database.SQLiteOpenHelper

/**
 * LocalCallStore — SQLCipher-encrypted local call history database.
 *
 * Schema:
 *   calls(id, number, transcript, category, confidence, action, created_at)
 *
 * Key:
 *   Derived from device fingerprint so call history is bound to device.
 *   In production: use Android Keystore-backed key derivation.
 *
 * Stores transcript + classification summary ONLY — never raw audio.
 */
class LocalCallStore private constructor(private val context: Context) {

    companion object {
        private const val TAG     = "LocalCallStore"
        private const val DB_NAME = "spamify_calls.db"
        private const val DB_VER  = 1

        @Volatile private var instance: LocalCallStore? = null

        fun getInstance(context: Context): LocalCallStore =
            instance ?: synchronized(this) {
                instance ?: LocalCallStore(context.applicationContext).also { instance = it }
            }
    }

    private val dbKey: String by lazy {
        DeviceFingerprintManager.getInstance(context).getFingerprint().take(32)
    }

    private inner class DbHelper(ctx: Context) :
        SQLiteOpenHelper(ctx, DB_NAME, null, DB_VER) {

        override fun onCreate(db: CipherDB) {
            db.execSQL("""
                CREATE TABLE IF NOT EXISTS calls (
                    id           INTEGER PRIMARY KEY AUTOINCREMENT,
                    number       TEXT NOT NULL,
                    transcript   TEXT,
                    category     TEXT,
                    confidence   REAL,
                    action       TEXT,
                    synced       INTEGER DEFAULT 0,
                    created_at   INTEGER DEFAULT (strftime('%s','now'))
                )
            """.trimIndent())
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_calls_number ON calls(number)")
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_calls_created ON calls(created_at DESC)")
        }

        override fun onUpgrade(db: CipherDB, oldVersion: Int, newVersion: Int) {}
    }

    private val helper = DbHelper(context)

    private fun openDb(): CipherDB {
        CipherDB.loadLibs(context)
        val dbFile = context.getDatabasePath(DB_NAME)
        dbFile.parentFile?.mkdirs()
        val db = CipherDB.openOrCreateDatabase(dbFile, dbKey, null)
        helper.onCreate(db)
        return db
    }

    fun saveCall(
        number: String,
        transcript: String,
        category: String,
        confidence: Float,
        action: String,
    ): Long {
        return try {
            openDb().use { db ->
                val values = ContentValues().apply {
                    put("number",     number)
                    put("transcript", transcript.take(5000))
                    put("category",   category)
                    put("confidence", confidence.toDouble())
                    put("action",     action)
                }
                db.insert("calls", null, values)
            }
        } catch (e: Exception) {
            Log.e(TAG, "saveCall failed", e)
            -1L
        }
    }

    fun getRecentCalls(limit: Int = 50): List<Map<String, Any>> {
        val calls = mutableListOf<Map<String, Any>>()
        try {
            openDb().use { db ->
                val cursor = db.query(
                    "calls", null, null, null, null, null,
                    "created_at DESC", limit.toString()
                )
                cursor.use {
                    while (it.moveToNext()) {
                        calls.add(mapOf(
                            "id"         to it.getInt(0),
                            "number"     to (it.getString(1) ?: ""),
                            "transcript" to (it.getString(2) ?: ""),
                            "category"   to (it.getString(3) ?: "unknown"),
                            "confidence" to it.getDouble(4),
                            "action"     to (it.getString(5) ?: ""),
                            "synced"     to (it.getInt(6) == 1),
                            "created_at" to it.getLong(7),
                        ))
                    }
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "getRecentCalls failed", e)
        }
        return calls
    }

    fun deleteCall(id: Int): Boolean {
        return try {
            openDb().use { db ->
                db.delete("calls", "id = ?", arrayOf(id.toString())) > 0
            }
        } catch (e: Exception) {
            Log.e(TAG, "deleteCall failed", e)
            false
        }
    }

    fun getUnsyncedCalls(): List<Map<String, Any>> {
        val calls = mutableListOf<Map<String, Any>>()
        try {
            openDb().use { db ->
                val cursor = db.query(
                    "calls", null, "synced = 0", null, null, null, "created_at ASC", "20"
                )
                cursor.use {
                    while (it.moveToNext()) {
                        calls.add(mapOf(
                            "id"         to it.getInt(0),
                            "number"     to (it.getString(1) ?: ""),
                            "transcript" to (it.getString(2) ?: ""),
                            "category"   to (it.getString(3) ?: "unknown"),
                            "confidence" to it.getDouble(4),
                            "action"     to (it.getString(5) ?: ""),
                        ))
                    }
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "getUnsyncedCalls failed", e)
        }
        return calls
    }

    fun markSynced(id: Int) {
        try {
            openDb().use { db ->
                val values = ContentValues().apply { put("synced", 1) }
                db.update("calls", values, "id = ?", arrayOf(id.toString()))
            }
        } catch (e: Exception) {
            Log.e(TAG, "markSynced failed", e)
        }
    }
}
