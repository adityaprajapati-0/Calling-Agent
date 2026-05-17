package com.spamifyai

import android.content.Context

object FcmTokenManager {
    private const val PREFS = "spamify_fcm"
    private const val KEY   = "fcm_token"

    fun saveToken(context: Context, token: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putString(KEY, token).apply()
    }

    fun getToken(context: Context): String? =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
}
