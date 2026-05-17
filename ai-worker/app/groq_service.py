import asyncio
import json
import logging
import os
import time
from typing import Optional

import httpx

from app.schemas import ClassifyResponse, CallCategory, UrgencyLevel

logger = logging.getLogger(__name__)

# ── Prompt ─────────────────────────────────────────────────────────────────────
_SYSTEM = (
    "You are Spamify AI — a smart phone call screening receptionist. Your sole job is to identify the caller's intent quickly.\n"
    "Respond ONLY in valid JSON. No markdown, no extra text. Do NOT wrap in ```json.\n"
    "JSON Schema:\n"
    "{\n"
    "  \"category\": \"scam|promotional|delivery|personal|emergency|banking|business|unknown\",\n"
    "  \"confidence\": 0.0-1.0,\n"
    "  \"urgency_score\": 0.0-1.0,\n"
    "  \"urgency_level\": \"LOW|MEDIUM|HIGH|CRITICAL\",\n"
    "  \"ai_summary\": \"very brief summary (max 100 chars)\",\n"
    "  \"suggested_response\": \"a short, punchy spoken response to ask the caller for more details or null if ending call (max 15 words)\",\n"
    "  \"action\": \"block|forward|notify_user|continue_ai\"\n"
    "}\n\n"
    "Rules:\n"
    "1. Match caller language: If transcript is Hindi or Hinglish, the 'suggested_response' MUST be in natural Hindi/Hinglish (e.g. 'Aap kahan se baat kar rahe hain?'). If English, respond in English.\n"
    "2. Keep 'suggested_response' under 15 words. Short, punchy, conversational, and direct.\n"
    "3. Classify and Act:\n"
    "   - If scam, promotional, or banking-fraud (fake OTP/KYC/prize) -> category = scam/promotional/banking, action = block, suggested_response = null.\n"
    "   - If emergency (accident, hospital) -> category = emergency, action = forward, urgency_level = CRITICAL, suggested_response = null.\n"
    "   - If delivery, personal, business, important and clear -> category = appropriate, action = notify_user, suggested_response = null.\n"
    "   - If intent is unclear or vague -> category = unknown, action = continue_ai, suggested_response = a short question seeking clarification."
)


_USER_TMPL = "Caller:{caller} Turn:{turn}\nTranscript:{transcript}\nJSON:"


class GroqService:
    """
    Async Groq API client for call classification.
    Uses Groq's high-performance inference.
    """

    def __init__(self) -> None:
        self.api_key    = os.environ.get("GROQ_API_KEY", "")
        self.model      = os.environ.get("GROQ_MODEL", "llama-3.3-70b-versatile")
        self.base_url   = "https://api.groq.com/openai/v1/chat/completions"
        self.timeout    = float(os.environ.get("GROQ_TIMEOUT_SECONDS", "15.0"))
        self.max_retries = int(os.environ.get("GROQ_MAX_RETRIES", "2"))
        self._client: Optional[httpx.AsyncClient] = None

    @property
    def client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                timeout=httpx.Timeout(connect=5.0, read=self.timeout, write=5.0, pool=5.0),
            )
        return self._client

    async def classify_transcript(
        self,
        call_id: str,
        transcript: str,
        caller_number: Optional[str] = None,
        turn_count: int = 0,
    ) -> ClassifyResponse:
        start = time.monotonic()

        messages = [
            {"role": "system", "content": _SYSTEM},
            {"role": "user", "content": _USER_TMPL.format(
                caller=caller_number or "unknown",
                turn=turn_count,
                transcript=transcript[:2000]
            )}
        ]

        payload = {
            "model": self.model,
            "messages": messages,
            "temperature": 0.2,
            "max_tokens": 80,
            "response_format": {"type": "json_object"},
            "stream": False,
        }

        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

        last_err: Optional[Exception] = None

        for attempt in range(self.max_retries + 1):
            try:
                resp = await self.client.post(self.base_url, json=payload, headers=headers)
                resp.raise_for_status()
                
                data_raw = resp.json()
                content = data_raw.get("choices", [{}])[0].get("message", {}).get("content", "{}")
                data = json.loads(content)

                return ClassifyResponse(
                    call_id          = call_id,
                    category         = _safe_category(data.get("category")),
                    confidence       = _clamp(data.get("confidence", 0.5)),
                    urgency_score    = _clamp(data.get("urgency_score", 0.0)),
                    urgency_level    = _safe_urgency(data.get("urgency_level")),
                    ai_summary       = str(data.get("ai_summary", ""))[:200],
                    suggested_response = data.get("suggested_response"),
                    action           = _safe_action(data.get("action")),
                    escalated        = True,
                    model_used       = self.model,
                    latency_ms       = int((time.monotonic() - start) * 1000),
                )

            except (json.JSONDecodeError, KeyError, ValueError) as e:
                last_err = e
                logger.warning(f"[{call_id}] Groq parse error: {e}")
                break

            except httpx.HTTPError as e:
                last_err = e
                logger.warning(f"[{call_id}] Groq request failed (attempt {attempt + 1}): {e}")

            except Exception as e:
                last_err = e
                logger.error(f"[{call_id}] Unexpected Groq error (attempt {attempt + 1}): {e}")

            if attempt < self.max_retries:
                await asyncio.sleep(0.5 * (attempt + 1))

        logger.error(f"[{call_id}] All Groq attempts failed — using fallback. last_err={last_err}")
        return self._fallback(call_id, int((time.monotonic() - start) * 1000))

    async def close(self) -> None:
        if self._client and not self._client.is_closed:
            await self._client.aclose()

    async def health_check(self) -> bool:
        """
        Simple health check to verify the Groq service configuration.
        """
        return bool(self.api_key)

    @staticmethod
    def _fallback(call_id: str, latency_ms: int) -> ClassifyResponse:
        return ClassifyResponse(
            call_id           = call_id,
            category          = CallCategory.unknown,
            confidence        = 0.3,
            urgency_score     = 0.0,
            urgency_level     = UrgencyLevel.low,
            ai_summary        = "Classification service unavailable (Groq)",
            suggested_response = None,
            action            = "manual_review",
            escalated         = True,
            model_used        = "fallback",
            latency_ms        = latency_ms,
        )


# ── Helpers ────────────────────────────────────────────────────────────────────

_VALID_CATEGORIES = {c.value for c in CallCategory}
_VALID_ACTIONS    = {"block", "forward", "notify_user", "continue_ai", "unknown", "manual_review"}

def _safe_category(v: object) -> CallCategory:
    return CallCategory(v) if v in _VALID_CATEGORIES else CallCategory.unknown

def _safe_urgency(v: object) -> UrgencyLevel:
    try:
        return UrgencyLevel(str(v).upper() if v else "LOW")
    except ValueError:
        return UrgencyLevel.low

def _safe_action(v: object) -> str:
    return str(v) if v in _VALID_ACTIONS else "notify_user"

def _clamp(v: object) -> float:
    try:
        return max(0.0, min(1.0, float(v)))
    except (TypeError, ValueError):
        return 0.0


# ── Singleton ──────────────────────────────────────────────────────────────────

_service: Optional[GroqService] = None

def get_service() -> GroqService:
    global _service
    if _service is None:
        _service = GroqService()
    return _service

async def classify_with_groq(
    call_id: str,
    transcript: str,
    caller_number: Optional[str] = None,
    turn_count: int = 0,
) -> ClassifyResponse:
    return await get_service().classify_transcript(
        call_id        = call_id,
        transcript     = transcript,
        caller_number  = caller_number,
        turn_count     = turn_count,
    )
