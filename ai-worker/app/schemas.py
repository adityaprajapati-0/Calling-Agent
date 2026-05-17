from pydantic import BaseModel, Field, field_validator
from typing import Optional, Literal
from enum import Enum


class CallCategory(str, Enum):
    scam = "scam"
    promotional = "promotional"
    delivery = "delivery"
    personal = "personal"
    emergency = "emergency"
    banking = "banking"
    business = "business"
    unknown = "unknown"


class UrgencyLevel(str, Enum):
    low = "LOW"
    medium = "MEDIUM"
    high = "HIGH"
    critical = "CRITICAL"


class ClassifyRequest(BaseModel):
    call_id: str = Field(..., description="UUID of the call record")
    transcript: str = Field(..., max_length=5000)
    caller_number: Optional[str] = Field(None, max_length=20)
    turn_count: int = Field(default=0, ge=0, le=10)
    user_id: Optional[str] = None

    @field_validator("transcript")
    @classmethod
    def strip_html(cls, v: str) -> str:
        import re
        clean = re.sub(r"<[^>]+>", "", v)
        return clean.strip()


class ClassifyResponse(BaseModel):
    call_id: str
    category: CallCategory
    confidence: float = Field(..., ge=0.0, le=1.0)
    urgency_score: float = Field(..., ge=0.0, le=1.0)
    urgency_level: UrgencyLevel
    ai_summary: str
    suggested_response: Optional[str] = None
    action: Literal["block", "forward", "notify_user", "continue_ai", "unknown", "manual_review"]
    escalated: bool = False
    model_used: str
    latency_ms: int


class JobPayload(BaseModel):
    call_id: str
    user_id: str
    caller_number: Optional[str] = None
    transcript: str
    turn_count: int = 0


class HealthResponse(BaseModel):
    status: str
    redis: bool
    gemma: bool
    queue_depth: int
