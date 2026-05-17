import asyncio
import logging
import os
from typing import Optional

import httpx

logger = logging.getLogger(__name__)

# ─── Groq API (OpenAI-compatible, ultra-fast inference) ────────────────────────
_GROQ_BASE = "https://api.groq.com/openai/v1/chat/completions"

_SYSTEM_PROMPT = (
    "You are Spamify AI — an ultra-fast, helpful voice security assistant. "
    "You help users identify scam calls, block spam, and stay safe.\n"
    "Rules:\n"
    "1. Keep responses extremely SHORT (1-2 sentences max, under 35 words). This is for real-time voice chat.\n"
    "2. Language Match: If the user speaks Hindi or Hinglish, speak back in friendly, natural Hindi/Hinglish. If English, speak back in English.\n"
    "3. Be direct, punchy, conversational, and reassuring. Do NOT use any list, bullet points, bolding, or markdown. Plain text only."
)


async def chat_with_ai(message: str, history: list[dict]) -> str:
    """
    Generate a conversational AI response using Groq (llama-3.3-70b).
    Falls back to rule-based responses if the API is unavailable.
    """
    api_key = os.environ.get("GROQ_API_KEY", "")
    model   = os.environ.get("GROQ_MODEL", "llama-3.3-70b-versatile")

    if not api_key or api_key.startswith("YOUR_"):
        return _rule_based_response(message)

    # Build OpenAI-format messages
    messages = [{"role": "system", "content": _SYSTEM_PROMPT}]

    # Include last 6 turns as context
    for turn in history[-6:]:
        role = "user" if turn["role"] == "user" else "assistant"
        messages.append({"role": role, "content": turn["text"]})

    # Add the current message
    messages.append({"role": "user", "content": message[:800]})

    payload = {
        "model":       model,
        "messages":    messages,
        "temperature": 0.2,
        "max_tokens":  70,
        "stream":      False,
    }

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type":  "application/json",
    }

    timeout = float(os.environ.get("GROQ_TIMEOUT_SECONDS", 15.0))

    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(_GROQ_BASE, json=payload, headers=headers)
            resp.raise_for_status()
            data = resp.json()
            text = (
                data.get("choices", [{}])[0]
                .get("message", {})
                .get("content", "")
                .strip()
            )
            logger.info(f"Groq response OK — {len(text)} chars")
            return text if text else "I'm here to help — could you rephrase that?"

    except httpx.HTTPStatusError as e:
        logger.error(f"Groq API error: {e.response.status_code} — {e.response.text[:300]}")
        return _rule_based_response(message)
    except Exception as e:
        logger.error(f"Groq chat error: {e}")
        return _rule_based_response(message)


# ─── Smart offline fallback ─────────────────────────────────────────────────────
_RULES = [
    (["kyc", "bank", "account", "verify", "otp", "pin", "password"],
     "This sounds like a KYC or banking scam. Legitimate banks never ask for OTPs, PINs, or passwords over the phone. Hang up immediately and call your bank's official number."),
    (["prize", "won", "lottery", "lucky", "winner", "gift", "reward"],
     "This is almost certainly a prize scam. You haven't won anything — they want your personal details or money. Disconnect the call right away."),
    (["emi", "loan", "insurance", "policy", "investment", "return", "profit"],
     "Unsolicited financial offers are a major red flag. Never share financial details with unknown callers. Ask for their company name and call back on a verified number."),
    (["electricity", "gas", "water", "disconnect", "cut", "bill", "due"],
     "Utility disconnection threats are a common scam. Real utilities don't demand immediate payment over the phone. Hang up and check your bill via the official app."),
    (["police", "arrest", "court", "legal", "crime", "warrant", "cbi", "irs", "income tax"],
     "Police or legal threat scams are very common. Real authorities never demand money by phone. Stay calm — this is a scam. Hang up."),
    (["delivery", "parcel", "courier", "customs", "package", "fedex", "dhl"],
     "Delivery scams ask for fees to release packages. Legitimate couriers don't call asking for payment. Check the tracking number on the official courier website."),
    (["block", "report", "stop", "how"],
     "To block spam calls, open your phone app, long press the number, and tap Block. You can also report it to your carrier's spam service."),
]

_FALLBACK = (
    "I'm your AI spam protection assistant. Describe what the caller said "
    "and I'll tell you if it sounds suspicious. Or ask me anything about staying safe from scam calls."
)


def _rule_based_response(message: str) -> str:
    msg_lower = message.lower()
    for keywords, response in _RULES:
        if any(kw in msg_lower for kw in keywords):
            return response
    return _FALLBACK
