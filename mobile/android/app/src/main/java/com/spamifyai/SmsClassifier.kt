package com.spamifyai

import android.content.Context
import java.util.regex.Pattern

/**
 * SMS threat + TRAI/DLT sender suffix classification.
 *
 * Header examples: AD-HDFCBK-S, VM-ICICIB-P, XX-GOVTMSG-G
 * Suffix: P=Promotional, T=Transactional, S=Service, G=Government, B=Business
 * Phone numbers (10+ digits) → private (personal) channel.
 */
object SmsClassifier {

    data class SmsResult(
        val threatType: String,
        val contentCategory: String,
        val senderChannel: String,
        val suffix: String?,
        val suffixLabel: String,
        val riskScore: Float,
        val flags: List<String>,
        val confidence: Float,
    )

    private val SUFFIX_LABELS = mapOf(
        "P" to "Promotional",
        "T" to "Transactional",
        "S" to "Service",
        "G" to "Government",
        "B" to "Business",
    )

    private val HEADER_SUFFIX = Pattern.compile(".*-([PTSGB])$", Pattern.CASE_INSENSITIVE)
    private val PHONE_SENDER = Pattern.compile("^\\+?[0-9]{10,13}$")
    private val OTP_PATTERN = Pattern.compile(
        "(?i)(otp|one[\\s-]?time|verification code|is your code|use code|do not share|never share)",
    )
    private val PHISHING_PATTERN = Pattern.compile(
        "(?i)(click here|verify (your|account)|account (suspended|blocked)|urgent action|bit\\.ly|tinyurl|phishing|update kyc)",
    )
    private val SCAM_PATTERN = Pattern.compile(
        "(?i)(lottery|you (have )?won|prize winner|share (your )?(pin|otp|password)|send money|fraud alert|irs|income tax refund)",
    )
    private val SPAM_PATTERN = Pattern.compile(
        "(?i)(unsubscribe|limited offer|buy now|cashback|loan approved|credit card offer|free gift)",
    )

    fun parseSenderSuffix(sender: String): Pair<String?, String> {
        val normalized = sender.trim().uppercase()
        val m = HEADER_SUFFIX.matcher(normalized)
        if (m.matches()) {
            val suffix = m.group(1)!!.uppercase()
            return suffix to (SUFFIX_LABELS[suffix] ?: suffix)
        }
        if (PHONE_SENDER.matcher(normalized.replace(" ", "")).matches()) {
            return "P" to "Private"
        }
        return null to "Unknown"
    }

    fun resolveSenderChannel(sender: String): String {
        val (suffix, label) = parseSenderSuffix(sender)
        return when {
            suffix == "G" || label == "Government" -> "government"
            suffix == "S" || label == "Service" -> "service"
            suffix == "T" || label == "Transactional" -> "transactional"
            suffix == "P" && label == "Private" -> "private"
            suffix == "P" || label == "Promotional" -> "promotional"
            suffix == "B" -> "service"
            else -> "unknown"
        }
    }

    fun classify(context: Context, sender: String, body: String): SmsResult {
        val (suffix, suffixLabel) = parseSenderSuffix(sender)
        val senderChannel = resolveSenderChannel(sender)
        val flags = mutableListOf<String>()
        val combined = "$sender $body".lowercase()

        var threatType = "safe"
        var riskScore = 0.1f

        when {
            OTP_PATTERN.matcher(combined).find() -> {
                threatType = "otp"
                riskScore = 0.55f
                flags.add("otp_detected")
            }
            PHISHING_PATTERN.matcher(combined).find() -> {
                threatType = "phishing"
                riskScore = 0.92f
                flags.add("phishing_pattern")
            }
            SCAM_PATTERN.matcher(combined).find() -> {
                threatType = "scam"
                riskScore = 0.95f
                flags.add("scam_pattern")
            }
            SPAM_PATTERN.matcher(combined).find() -> {
                threatType = "spam"
                riskScore = 0.75f
                flags.add("spam_pattern")
            }
        }

        val ai = try {
            SpamifyIntentClassifier.getInstance(context).classify(body.ifBlank { sender })
        } catch (_: Exception) {
            null
        }

        val contentCategory = ai?.category ?: "unknown"
        val confidence = ai?.confidence ?: 0f

        if (threatType == "safe") {
            when (contentCategory) {
                "scam", "banking" -> {
                    if (contentCategory == "scam" || confidence > 0.7f) {
                        threatType = if (contentCategory == "scam") "scam" else "phishing"
                        riskScore = maxOf(riskScore, confidence)
                        flags.add("ai_$contentCategory")
                    }
                }
                "promotional" -> {
                    threatType = "spam"
                    riskScore = maxOf(riskScore, 0.5f)
                    flags.add("ai_promotional")
                }
            }
        }

        if (suffix == "G") riskScore = minOf(riskScore, 0.35f)
        if (senderChannel == "private" && threatType == "spam") riskScore *= 0.7f

        return SmsResult(
            threatType = threatType,
            contentCategory = contentCategory,
            senderChannel = senderChannel,
            suffix = suffix,
            suffixLabel = suffixLabel,
            riskScore = riskScore.coerceIn(0f, 1f),
            flags = flags,
            confidence = confidence,
        )
    }
}
