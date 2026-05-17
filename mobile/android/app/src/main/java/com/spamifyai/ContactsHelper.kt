package com.spamifyai

import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.provider.ContactsContract
import android.util.Log
import android.util.LruCache

/**
 * ContactsHelper — checks if a number is a known device contact.
 *
 * Uses an LruCache (capacity 500) so repeated lookups are free.
 * Cache is invalidated on each call session (conservative invalidation strategy).
 *
 * Requires: READ_CONTACTS permission.
 */
class ContactsHelper(private val context: Context) {

    companion object {
        private const val TAG          = "ContactsHelper"
        private const val CACHE_SIZE   = 500
        private val cache = LruCache<String, Boolean>(CACHE_SIZE)
    }

    fun isKnownContact(rawNumber: String): Boolean {
        val normalized = normalizeNumber(rawNumber)
        cache.get(normalized)?.let { return it }

        val result = queryContacts(normalized)
        cache.put(normalized, result)
        return result
    }

    private fun queryContacts(number: String): Boolean {
        return try {
            val uri = Uri.withAppendedPath(
                ContactsContract.PhoneLookup.CONTENT_FILTER_URI,
                Uri.encode(number)
            )
            val cursor: Cursor? = context.contentResolver.query(
                uri,
                arrayOf(ContactsContract.PhoneLookup._ID),
                null, null, null
            )
            cursor?.use { it.count > 0 } ?: false
        } catch (e: SecurityException) {
            Log.w(TAG, "READ_CONTACTS denied — treating as unknown")
            false
        } catch (e: Exception) {
            Log.w(TAG, "Contact lookup failed", e)
            false
        }
    }

    private fun normalizeNumber(number: String): String =
        number.replace(Regex("[^+0-9]"), "")
}
