package com.spamifyai

import android.content.Context
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.util.Log
import android.os.Bundle
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import java.util.Locale
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import java.util.UUID

/**
 * SpamifyTTSManager — singleton Android TTS manager with voice personalization.
 *
 * Supports:
 *   - Gender:   MALE | FEMALE
 *   - Language: ENGLISH | HINDI
 *   - Style:    PROFESSIONAL | FRIENDLY
 *
 * Uses Android native TextToSpeech only — zero cloud cost.
 *
 * Greetings are composited from style + language at runtime:
 *   PROFESSIONAL + ENGLISH → "Hello, please state the purpose of your call."
 *   FRIENDLY     + ENGLISH → "Hi there! What can I help you with today?"
 *   PROFESSIONAL + HINDI   → "Namaste, kripya bataye aap kis kaam se call kar rahe hain."
 *   FRIENDLY     + HINDI   → "Namaste! Aap humse kaise madad chahte hain?"
 */
class SpamifyTTSManager private constructor(private val context: Context) {

    enum class VoiceGender { MALE, FEMALE }
    enum class Language     { ENGLISH, HINDI }
    enum class Style        { PROFESSIONAL, FRIENDLY }

    data class VoiceProfile(
        val gender:   VoiceGender = VoiceGender.FEMALE,
        val language: Language    = Language.ENGLISH,
        val style:    Style       = Style.PROFESSIONAL,
        val speechRate: Float     = 0.95f,
        val pitch:      Float     = 1.0f,
    )

    companion object {
        private const val TAG = "SpamifyTTS"

        @Volatile private var instance: SpamifyTTSManager? = null

        fun getInstance(context: Context): SpamifyTTSManager =
            instance ?: synchronized(this) {
                instance ?: SpamifyTTSManager(context.applicationContext).also { instance = it }
            }

        private val GREETINGS: Map<Pair<Language, Style>, String> = mapOf(
            (Language.ENGLISH to Style.PROFESSIONAL) to
                "Hello, please state the purpose of your call.",
            (Language.ENGLISH to Style.FRIENDLY) to
                "Hi there! Please go ahead and tell me why you're calling.",
            (Language.HINDI   to Style.PROFESSIONAL) to
                "Namaste, kripya bataye aap kis kaam se call kar rahe hain.",
            (Language.HINDI   to Style.FRIENDLY) to
                "Namaste! Aap humse kaise madad chahte hain?",
        )

        private val FOLLOW_UP: Map<Pair<Language, Style>, String> = mapOf(
            (Language.ENGLISH to Style.PROFESSIONAL) to
                "Thank you. Could you please provide more details?",
            (Language.ENGLISH to Style.FRIENDLY) to
                "Got it! Can you tell me a bit more?",
            (Language.HINDI   to Style.PROFESSIONAL) to
                "Dhanyavaad. Kripya thoda aur detail dijiye.",
            (Language.HINDI   to Style.FRIENDLY) to
                "Theek hai! Thoda aur batayenge?",
        )
    }

    private var tts: TextToSpeech? = null
    private var isReady = false
    var profile: VoiceProfile = VoiceProfile()
        private set

    init {
        Log.d(TAG, "Initializing TTS engine...")
        val googleEngine = "com.google.android.tts"
        
        val attr = android.media.AudioAttributes.Builder()
            .setUsage(android.media.AudioAttributes.USAGE_ALARM)
            .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()

        val initListener = TextToSpeech.OnInitListener { status ->
            if (status == TextToSpeech.SUCCESS) {
                tts?.setAudioAttributes(attr)
                applyProfile(profile)
                isReady = true
                Log.i(TAG, "TTS initialized successfully with engine: ${tts?.defaultEngine}")
            } else {
                Log.e(TAG, "TTS init failed with status: $status")
                if (tts?.defaultEngine == googleEngine) {
                    Log.i(TAG, "Retrying with default TTS engine...")
                    tts = TextToSpeech(context) { s ->
                        if (s == TextToSpeech.SUCCESS) {
                            tts?.setAudioAttributes(attr)
                            applyProfile(profile)
                            isReady = true
                            Log.i(TAG, "Default TTS initialized successfully")
                        } else {
                            Log.e(TAG, "Fallback TTS also failed: $s")
                        }
                    }
                }
            }
        }

        tts = TextToSpeech(context, initListener, googleEngine)
    }

    fun setProfile(newProfile: VoiceProfile) {
        profile = newProfile
        if (isReady) applyProfile(newProfile)
    }

    private fun applyProfile(p: VoiceProfile) {
        val locale = when (p.language) {
            Language.ENGLISH -> Locale.US
            Language.HINDI   -> Locale("hi", "IN")
        }

        val result = tts?.setLanguage(locale)
        if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
            Log.w(TAG, "Language not supported: $locale, falling back to English")
            tts?.setLanguage(Locale.US)
        }

        tts?.setSpeechRate(p.speechRate)
        tts?.setPitch(p.pitch)

        try {
            val voices = tts?.voices
            if (voices != null && voices.isNotEmpty()) {
                val preferredVoice = selectVoice(voices, p, locale)
                if (preferredVoice != null) {
                    tts?.voice = preferredVoice
                    Log.d(TAG, "Using voice: ${preferredVoice.name}")
                }
            } else {
                Log.w(TAG, "No voices available from TTS engine, using default for language")
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error selecting voice: ${e.message}")
        }
    }

    private fun selectVoice(voices: Set<Voice>, p: VoiceProfile, locale: Locale): Voice? {
        val genderHint = if (p.gender == VoiceGender.FEMALE) "female" else "male"
        val localeName = locale.toLanguageTag().lowercase()

        return voices
            .filter { it.locale.toLanguageTag().lowercase().startsWith(localeName.substring(0, 2)) }
            .filter { !it.isNetworkConnectionRequired }
            .maxByOrNull { voice ->
                var s = 0
                if (voice.name.lowercase().contains(genderHint)) s += 10
                if (voice.locale == locale) s += 5
                if (voice.quality >= Voice.QUALITY_NORMAL) s += 3
                s
            }
    }

    suspend fun speakGreeting(): Boolean =
        speak(getGreeting())

    suspend fun speakFollowUp(): Boolean =
        speak(getFollowUp())

    suspend fun speak(text: String): Boolean {
        if (!isReady) {
            Log.w(TAG, "TTS not ready, waiting...")
            // Wait up to 2 seconds for readiness if called too early
            var waited = 0
            while (!isReady && waited < 2000) {
                kotlinx.coroutines.delay(100)
                waited += 100
            }
            if (!isReady) {
                Log.e(TAG, "TTS failed to become ready")
                return false
            }
        }

        if (text.isBlank()) return true

        // Log media volume for debugging
        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as android.media.AudioManager
        
        // CRITICAL: Force normal mode to break out of any simulated phone call states that duck volume!
        audioManager.mode = android.media.AudioManager.MODE_NORMAL
        
        // Force speakerphone on just in case it's routing to the earpiece
        audioManager.isSpeakerphoneOn = true

        // Maximize ALARM volume (since we switched the AudioAttributes to USAGE_ALARM)
        val maxAlarmVolume = audioManager.getStreamMaxVolume(android.media.AudioManager.STREAM_ALARM)
        audioManager.setStreamVolume(android.media.AudioManager.STREAM_ALARM, maxAlarmVolume, 0)

        // Also maximize MUSIC volume just as a fallback
        val maxMusicVolume = audioManager.getStreamMaxVolume(android.media.AudioManager.STREAM_MUSIC)
        audioManager.setStreamVolume(android.media.AudioManager.STREAM_MUSIC, maxMusicVolume, 0)
        
        Log.i(TAG, "Forced NORMAL MODE, Alarm Vol: $maxAlarmVolume, Music Vol: $maxMusicVolume, Speakerphone: ON")

        return withTimeoutOrNull(10000) {
            suspendCancellableCoroutine { cont ->
                val utteranceId = "spamify_${System.currentTimeMillis()}"
                
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(id: String?) {
                        Log.i(TAG, "TTS Started: $id for text: ${text.take(20)}...")
                    }
                    
                    override fun onDone(id: String?) {
                        if (id == utteranceId && cont.isActive) {
                            Log.i(TAG, "TTS Finished: $id")
                            cont.resume(true)
                        }
                    }
                    
                    override fun onError(id: String?) {
                        if (id == utteranceId && cont.isActive) {
                            Log.e(TAG, "TTS Error: $id")
                            cont.resume(false)
                        }
                    }

                    override fun onStop(id: String?, interrupted: Boolean) {
                        if (id == utteranceId && cont.isActive) {
                            Log.w(TAG, "TTS Stopped/Interrupted: $id")
                            cont.resume(false)
                        }
                    }
                })

                val params = Bundle().apply {
                    putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, utteranceId)
                    putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f)
                }

                val result = tts?.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceId)
                if (result == TextToSpeech.ERROR) {
                    Log.e(TAG, "TTS speak returned ERROR for text: $text")
                    if (cont.isActive) cont.resume(false)
                }
                
                cont.invokeOnCancellation { 
                    Log.d(TAG, "Coroutine cancelled for $utteranceId")
                    tts?.stop() 
                }
            }
        } ?: run {
            Log.e(TAG, "TTS timeout (10s) for text: $text")
            false
        }
    }

    fun stop() = tts?.stop()

    fun getGreeting(): String =
        GREETINGS[profile.language to profile.style]
            ?: "Hello, please state the purpose of your call."

    fun getFollowUp(): String =
        FOLLOW_UP[profile.language to profile.style]
            ?: "Could you please provide more details?"

    fun isAvailable(): Boolean = isReady

    fun getAvailableVoices(): List<String> {
        if (!isReady) return emptyList()
        return try {
            tts?.voices?.filter { !it.isNetworkConnectionRequired }
                ?.map { "${it.name} (${it.locale.displayName})" }
                ?: emptyList()
        } catch (e: Exception) {
            emptyList()
        }
    }

    fun shutdown() {
        tts?.stop()
        tts?.shutdown()
        tts = null
        isReady = false
        instance = null
    }
}
