package com.spamifyai

import android.content.Context
import android.speech.tts.TextToSpeech
import com.facebook.react.bridge.*
import kotlinx.coroutines.*

/**
 * VoiceSettingsModule — React Native bridge to SpamifyTTSManager.
 *
 * Lets the Settings screen persist and apply the user's voice profile.
 * Profile is also stored in SharedPreferences so it survives app restarts
 * and gets picked up by SpamifyForegroundService on next call session.
 *
 * JS-exposed methods:
 *   setVoiceProfile({ gender, language, style })  → void
 *   getVoiceProfile()                              → { gender, language, style }
 *   getAvailableVoices()                           → string[] (TTS voice names on device)
 *   previewGreeting()                              → void (speaks greeting with current profile)
 */
class VoiceSettingsModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val PREFS_NAME   = "spamify_voice"
        private const val KEY_GENDER   = "gender"
        private const val KEY_LANGUAGE = "language"
        private const val KEY_STYLE    = "style"
    }

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    override fun getName() = "VoiceSettingsModule"

    private val prefs by lazy {
        reactApplicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    }

    @ReactMethod
    fun setVoiceProfile(options: ReadableMap, promise: Promise) {
        val gender   = options.getString("gender")   ?: "FEMALE"
        val language = options.getString("language") ?: "ENGLISH"
        val style    = options.getString("style")    ?: "PROFESSIONAL"

        try {
            val voiceGender   = SpamifyTTSManager.VoiceGender.valueOf(gender.uppercase())
            val voiceLang     = SpamifyTTSManager.Language.valueOf(language.uppercase())
            val voiceStyle    = SpamifyTTSManager.Style.valueOf(style.uppercase())

            val profile = SpamifyTTSManager.VoiceProfile(
                gender   = voiceGender,
                language = voiceLang,
                style    = voiceStyle,
            )

            SpamifyTTSManager.getInstance(reactApplicationContext).setProfile(profile)

            prefs.edit()
                .putString(KEY_GENDER,   gender.uppercase())
                .putString(KEY_LANGUAGE, language.uppercase())
                .putString(KEY_STYLE,    style.uppercase())
                .apply()

            promise.resolve(true)
        } catch (e: IllegalArgumentException) {
            promise.reject("INVALID_PROFILE", "Invalid voice profile value: ${e.message}")
        }
    }

    @ReactMethod
    fun getVoiceProfile(promise: Promise) {
        val gender   = prefs.getString(KEY_GENDER,   "FEMALE")
        val language = prefs.getString(KEY_LANGUAGE, "ENGLISH")
        val style    = prefs.getString(KEY_STYLE,    "PROFESSIONAL")

        val result = Arguments.createMap().apply {
            putString("gender",   gender)
            putString("language", language)
            putString("style",    style)
        }
        promise.resolve(result)
    }

    @ReactMethod
    fun previewGreeting(promise: Promise) {
        speakInternal(SpamifyTTSManager.getInstance(reactApplicationContext).getGreeting(), promise)
    }

    @ReactMethod
    fun speakText(text: String, promise: Promise) {
        speakInternal(text, promise)
    }

    @ReactMethod
    fun speakFollowUp(promise: Promise) {
        speakInternal(SpamifyTTSManager.getInstance(reactApplicationContext).getFollowUp(), promise)
    }

    @ReactMethod
    fun stopSpeaking(promise: Promise) {
        SpamifyTTSManager.getInstance(reactApplicationContext).stop()
        promise.resolve(true)
    }

    @ReactMethod
    fun getAgentScripts(promise: Promise) {
        val tts = SpamifyTTSManager.getInstance(reactApplicationContext)
        val result = Arguments.createMap().apply {
            putString("greeting", tts.getGreeting())
            putString("followUp", tts.getFollowUp())
        }
        promise.resolve(result)
    }

    private fun speakInternal(text: String, promise: Promise) {
        val tts = SpamifyTTSManager.getInstance(reactApplicationContext)
        if (!tts.isAvailable()) {
            promise.reject("TTS_NOT_READY", "TTS engine not initialized")
            return
        }
        scope.launch {
            try {
                tts.speak(text)
                withContext(Dispatchers.Main) { promise.resolve(true) }
            } catch (e: Exception) {
                withContext(Dispatchers.Main) { promise.reject("TTS_ERROR", e.message) }
            }
        }
    }

    @ReactMethod
    fun getAvailableVoices(promise: Promise) {
        val tts = SpamifyTTSManager.getInstance(reactApplicationContext)
        val voices = tts.getAvailableVoices()
        val result = Arguments.createArray()
        voices.forEach { result.pushString(it) }
        promise.resolve(result)
    }

    override fun onCatalystInstanceDestroy() {
        scope.cancel()
    }
}
