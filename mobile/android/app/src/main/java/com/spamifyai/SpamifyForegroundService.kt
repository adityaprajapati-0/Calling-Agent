package com.spamifyai

import android.app.*
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import kotlinx.coroutines.*

/**
 * SpamifyForegroundService — persistent foreground service.
 *
 * Responsibilities:
 *  1. Keep the app alive in background for call screening
 *  2. Manage AI call sessions (TTS → STT → classify → decide)
 *  3. Report results back to React Native via CallEventBroadcaster
 *
 * Started by:
 *  - SpamifyCallScreeningService.startAiSession()
 *  - BootReceiver (on device restart)
 *
 * AI Session flow per call:
 *  1. SpamifyTTSManager.speakGreeting()
 *  2. SpamifySpeechRecognizer.startListening()
 *  3. On final transcript → SpamifyIntentClassifier.classify()
 *  4. If needsCloudEscalate → POST /api/v1/ai/classify (Gemma)
 *  5. Apply decision: block/forward/notify/continue
 *  6. Emit result to RN via CallEventBroadcaster
 *  7. Increment device usage counter
 */
class SpamifyForegroundService : Service() {

    companion object {
        private const val TAG             = "SpamifyFGS"
        private const val CHANNEL_ID      = "spamify_screening"
        private const val CHANNEL_NAME    = "AI Call Screening"
        private const val NOTIF_ID        = 1001
        private const val ACTION_START_AI = "com.spamifyai.START_AI_CALL"
        const val EXTRA_NUMBER            = "caller_number"
        private const val MAX_TURNS       = 3
        private const val TURN_TIMEOUT_MS = 8_000L

        fun startAiCall(context: Context, callerNumber: String) {
            val intent = Intent(context, SpamifyForegroundService::class.java).apply {
                action = ACTION_START_AI
                putExtra(EXTRA_NUMBER, callerNumber)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }

        fun startScreeningMode(context: Context) {
            val intent = Intent(context, SpamifyForegroundService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }
    }

    private val scope  = CoroutineScope(Dispatchers.IO + SupervisorJob())
    private val sessions = mutableMapOf<String, Job>()

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val hasMic = checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) ==
                    android.content.pm.PackageManager.PERMISSION_GRANTED
                if (hasMic) {
                    startForeground(NOTIF_ID, buildNotification("AI protection active"),
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
                } else {
                    // Permission not yet granted — start without microphone type (safe)
                    startForeground(NOTIF_ID, buildNotification("AI protection active"))
                }
            } else {
                startForeground(NOTIF_ID, buildNotification("AI protection active"))
            }
        } catch (e: Exception) {
            Log.e(TAG, "startForeground failed, retrying without mic type", e)
            try { startForeground(NOTIF_ID, buildNotification("AI protection active")) }
            catch (ex: Exception) { Log.e(TAG, "startForeground failed completely", ex) }
        }
        Log.d(TAG, "Foreground service started")

    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_START_AI) {
            val number = intent.getStringExtra(EXTRA_NUMBER) ?: return START_STICKY
            launchAiSession(number)
        }
        return START_STICKY
    }

    private fun launchAiSession(callerNumber: String) {
        if (sessions.containsKey(callerNumber)) return

        sessions[callerNumber] = scope.launch {
            Log.d(TAG, "AI session started for: $callerNumber")
            updateNotification("Screening: $callerNumber")

            val tts        = SpamifyTTSManager.getInstance(applicationContext)
            val stt        = SpamifySpeechRecognizer(applicationContext)
            val classifier = SpamifyIntentClassifier.getInstance(applicationContext)

            if (!stt.initialize()) {
                Log.e(TAG, "STT init failed, falling back to cloud for $callerNumber")
                escalateToCloud(callerNumber, "", 0)
                return@launch
            }

            var fullTranscript = StringBuilder()
            var turnCount = 0
            var decided = false
            var currentSpeech = tts.getGreeting()

            try {
                while (turnCount < MAX_TURNS && !decided) {
                    tts.speak(currentSpeech)

                    stt.startListening()
                    val utterance = withTimeoutOrNull(TURN_TIMEOUT_MS) {
                        stt.transcriptChannel.receive()
                    } ?: ""
                    stt.stopListening()

                    if (utterance.isNotBlank()) {
                        fullTranscript.append(" ").append(utterance)
                    }

                    val transcript = fullTranscript.toString().trim()
                    if (transcript.isBlank()) {
                        turnCount++
                        currentSpeech = tts.getFollowUp()
                        continue
                    }

                    val result = classifier.classify(transcript)
                    Log.d(TAG, "Classification: ${result.category} (${result.confidence}) turn=$turnCount")

                    when {
                        result.category == "emergency" -> {
                            applyDecision(callerNumber, "forward", result.category, result.confidence, transcript)
                            decided = true
                        }
                        !result.needsCloudEscalate -> {
                            applyDecision(callerNumber, result.action, result.category, result.confidence, transcript)
                            decided = true
                        }
                        else -> {
                            Log.d(TAG, "Escalating turn $turnCount to cloud...")
                            val cloudRes = CloudAiClient.getInstance(applicationContext).classify(callerNumber, transcript)
                            Log.d(TAG, "Cloud response: ${cloudRes.action} / ${cloudRes.category}")

                            if (cloudRes.action != "continue_ai" || turnCount >= MAX_TURNS - 1) {
                                applyDecision(callerNumber, cloudRes.action, cloudRes.category, cloudRes.confidence, transcript)
                                decided = true
                            } else {
                                currentSpeech = cloudRes.suggestedResponse ?: tts.getFollowUp()
                                turnCount++
                            }
                        }
                    }
                }

                if (!decided) {
                    applyDecision(callerNumber, "notify_user", "unknown", 0.0f, fullTranscript.toString())
                }

            } finally {
                stt.release()
                DeviceFingerprintManager.getInstance(applicationContext)
                    .incrementAiCallUsage()
                sessions.remove(callerNumber)
                updateNotification("AI protection active")
            }
        }
    }

    private suspend fun escalateToCloud(number: String, transcript: String, turns: Int) {
        Log.d(TAG, "Escalating to cloud for $number (turns=$turns)")
        try {
            val result = CloudAiClient.getInstance(applicationContext)
                .classify(number, transcript)
            applyDecision(number, result.action, result.category, result.confidence, transcript)
        } catch (e: Exception) {
            Log.e(TAG, "Cloud escalation failed", e)
            applyDecision(number, "notify_user", "unknown", 0.0f, transcript)
        }
    }

    private fun applyDecision(
        number: String,
        action: String,
        category: String,
        confidence: Float,
        transcript: String,
    ) {
        Log.d(TAG, "Decision for $number: $action / $category")
        CallEventBroadcaster.emit(applicationContext, number, action, category, confidence)
        LocalCallStore.getInstance(applicationContext)
            .saveCall(number, transcript, category, confidence, action)
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val chan = NotificationChannel(
                CHANNEL_ID,
                CHANNEL_NAME,
                NotificationManager.IMPORTANCE_LOW
            ).apply { setShowBadge(false) }
            (getSystemService(NOTIFICATION_SERVICE) as NotificationManager)
                .createNotificationChannel(chan)
        }
    }

    private fun buildNotification(text: String): Notification {
        val pendingIntent = PendingIntent.getActivity(
            this, 0,
            packageManager.getLaunchIntentForPackage(packageName),
            PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Spamify AI")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setOngoing(true)
            .setContentIntent(pendingIntent)
            .build()
    }

    private fun updateNotification(text: String) {
        val manager = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(NOTIF_ID, buildNotification(text))
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        super.onDestroy()
        scope.cancel()
        Log.d(TAG, "Foreground service destroyed")
    }
}
