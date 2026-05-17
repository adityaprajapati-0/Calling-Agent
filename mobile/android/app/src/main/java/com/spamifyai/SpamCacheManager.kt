package com.spamifyai

import android.content.Context
import android.content.SharedPreferences
import android.util.Log

/**
 * SpamCacheManager — local fast-path spam number cache.
 *
 * Backed by SharedPreferences (Set<String>). Populated by:
 *   - Backend sync  (/api/v1/spam/sync)
 *   - User reports  (/api/v1/spam/report)
 *   - Community blacklist on first install
 *
 * Lookup is O(1) — checked before any AI session starts.
 * Max size: 10,000 numbers (adequate for MVP; use SQLite beyond that).
 */
class SpamCacheManager private constructor(context: Context) {

    companion object {
        private const val TAG        = "SpamCache"
        private const val PREFS_NAME = "spamify_spam_cache"
        private const val KEY_NUMBERS= "blocked_numbers"
        private const val MAX_SIZE   = 10_000

        @Volatile private var instance: SpamCacheManager? = null

        fun getInstance(context: Context): SpamCacheManager =
            instance ?: synchronized(this) {
                instance ?: SpamCacheManager(context.applicationContext).also { instance = it }
            }
    }

    private val prefs: SharedPreferences =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private var cachedSet: MutableSet<String> = loadFromPrefs()

    fun isBlocked(number: String): Boolean {
        val normalized = normalize(number)
        return cachedSet.contains(normalized)
    }

    fun addNumber(number: String) {
        val normalized = normalize(number)
        if (cachedSet.size >= MAX_SIZE) {
            Log.w(TAG, "Cache full — removing oldest entries")
            cachedSet = cachedSet.toList().takeLast(MAX_SIZE - 100).toMutableSet()
        }
        cachedSet.add(normalized)
        persist()
    }

    fun addNumbers(numbers: List<String>) {
        numbers.forEach { cachedSet.add(normalize(it)) }
        persist()
    }

    fun removeNumber(number: String) {
        cachedSet.remove(normalize(number))
        persist()
    }

    fun getAll(): Set<String> = cachedSet.toSet()

    fun size(): Int = cachedSet.size

    private fun loadFromPrefs(): MutableSet<String> =
        prefs.getStringSet(KEY_NUMBERS, mutableSetOf())?.toMutableSet() ?: mutableSetOf()

    private fun persist() {
        prefs.edit().putStringSet(KEY_NUMBERS, cachedSet.toSet()).apply()
    }

    private fun normalize(number: String): String =
        number.replace(Regex("[^+0-9]"), "")
}
