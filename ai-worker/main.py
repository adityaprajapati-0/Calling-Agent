import asyncio
import json
import logging
import os
import time
from contextlib import asynccontextmanager
from typing import Optional

from dotenv import load_dotenv
load_dotenv()

from fastapi import FastAPI, HTTPException, BackgroundTasks, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from prometheus_fastapi_instrumentator import Instrumentator
from pydantic import BaseModel


class ChatRequest(BaseModel):
    message: str
    history: list[dict] = []


class ChatResponse(BaseModel):
    reply: str
    latency_ms: int

from app.schemas import ClassifyRequest, ClassifyResponse, HealthResponse
from app.groq_service import classify_with_groq, get_service
from app.chat_service import chat_with_ai
from app.queue_worker import run_worker

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger(__name__)

worker_task: Optional[asyncio.Task] = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global worker_task
    logger.info("🚀 Spamify AI Worker starting (Groq backend)...")
    worker_task = asyncio.create_task(run_worker())
    yield
    if worker_task:
        worker_task.cancel()
        try:
            await worker_task
        except asyncio.CancelledError:
            pass
    await get_service().close()
    logger.info("✅ Spamify AI Worker stopped")


app = FastAPI(
    title="Spamify AI Worker",
    description="FastAPI AI classification worker — local Ollama inference (gemma3:4b)",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

Instrumentator().instrument(app).expose(app)


@app.get("/health", response_model=HealthResponse)
async def health():
    redis_ok = False
    queue_depth = 0
    try:
        from redis.asyncio import Redis
        r = await Redis.from_url(os.environ.get("REDIS_URL", "redis://localhost:6379"))
        await r.ping()
        queue_depth = await r.llen("bull:classify:wait") or 0
        await r.aclose()
        redis_ok = True
    except Exception:
        pass

    gemma_ok = await get_service().health_check()

    return HealthResponse(
        status="ok" if (redis_ok and gemma_ok) else "degraded",
        redis=redis_ok,
        gemma=gemma_ok,
        queue_depth=queue_depth,
    )


@app.post("/classify", response_model=ClassifyResponse)
async def classify_sync(req: ClassifyRequest):
    """
    Synchronous classification endpoint — used as fallback when queue is unavailable.
    Normal path uses the BullMQ queue + WebSocket push.
    """
    if os.environ.get("TESTING") == "true":
        return ClassifyResponse(
            call_id=req.call_id,
            category="unknown",
            confidence=0.5,
            urgency_score=0.0,
            urgency_level="LOW",
            ai_summary="Test classification",
            suggested_response=None,
            action="unknown",
            escalated=True,
            model_used="test",
            latency_ms=0,
        )

    start = time.monotonic()
    result = await classify_with_groq(
        call_id=req.call_id,
        transcript=req.transcript,
        caller_number=req.caller_number,
        turn_count=req.turn_count,
    )

    logger.info(
        f"Sync classify: call={req.call_id} category={result.category} "
        f"confidence={result.confidence:.2f} latency={result.latency_ms}ms"
    )
    return result


@app.post("/classify/sync", response_model=ClassifyResponse)
async def classify_sync_alias(req: ClassifyRequest):
    """Alias for /classify — used by backend fallback path."""
    return await classify_sync(req)


# ── Conversational Chat ───────────────────────────────────────────────────────

@app.post("/chat", response_model=ChatResponse)
async def chat(req: ChatRequest):
    """
    Single-turn chat endpoint.
    POST { message, history } → { reply, latency_ms }
    """
    start = time.monotonic()
    reply = await chat_with_ai(req.message, req.history)
    return ChatResponse(reply=reply, latency_ms=int((time.monotonic() - start) * 1000))


@app.websocket("/ws/chat")
async def chat_ws(ws: WebSocket):
    """
    Real-time conversational AI over WebSocket.

    Client sends:  { "type": "message", "text": "..." }
    Server sends:  { "type": "reply",   "text": "...", "latency_ms": N }
                   { "type": "error",   "message": "..." }
                   { "type": "pong" }  (in response to { "type": "ping" })
    """
    await ws.accept()
    history: list[dict] = []
    logger.info("WS /ws/chat connected")

    # Send welcome
    await ws.send_json({
        "type": "reply",
        "text": "Hi! I'm Spamify AI. You can describe a suspicious call or ask me anything about scam protection.",
        "latency_ms": 0,
    })

    try:
        while True:
            raw = await ws.receive_text()
            try:
                msg = json.loads(raw)
            except Exception:
                await ws.send_json({"type": "error", "message": "Invalid JSON"})
                continue

            if msg.get("type") == "ping":
                await ws.send_json({"type": "pong"})
                continue

            if msg.get("type") != "message" or not msg.get("text", "").strip():
                await ws.send_json({"type": "error", "message": "Expected {type:'message', text:'...'}" })
                continue

            user_text = msg["text"].strip()
            history.append({"role": "user", "text": user_text})

            # Send typing indicator
            await ws.send_json({"type": "typing"})

            start = time.monotonic()
            reply = await chat_with_ai(user_text, history)
            latency = int((time.monotonic() - start) * 1000)

            history.append({"role": "ai", "text": reply})

            await ws.send_json({"type": "reply", "text": reply, "latency_ms": latency})

    except WebSocketDisconnect:
        logger.info("WS /ws/chat disconnected")
    except Exception as e:
        logger.error(f"WS /ws/chat error: {e}")
        try:
            await ws.send_json({"type": "error", "message": str(e)})
        except Exception:
            pass
