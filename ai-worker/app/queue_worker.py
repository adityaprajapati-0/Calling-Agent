import asyncio
import json
import logging
import os
from redis.asyncio import Redis
from app.schemas import JobPayload
from app.groq_service import classify_with_groq

logger = logging.getLogger(__name__)

QUEUE_KEY = "bull:classify:wait"
PROCESSING_KEY = "bull:classify:active"
FAILED_KEY = "bull:classify:failed"
RESULT_CHANNEL = "classification:result"

MAX_RETRIES = 3
RETRY_BACKOFF_MS = [500, 1000, 2000]


async def get_redis() -> Redis:
    redis_url = os.environ.get("REDIS_URL", "redis://localhost:6379")
    return Redis.from_url(redis_url, decode_responses=True)


async def process_job(redis: Redis, job_data: dict) -> None:
    try:
        payload = JobPayload(**job_data)
        logger.info(f"Processing classify job for call {payload.call_id}")

        result = await classify_with_groq(
            call_id=payload.call_id,
            transcript=payload.transcript,
            caller_number=payload.caller_number,
            turn_count=payload.turn_count,
        )

        result_dict = result.model_dump()
        result_dict["user_id"] = payload.user_id

        await redis.publish(RESULT_CHANNEL, json.dumps(result_dict))
        logger.info(
            f"Published classification result: call={payload.call_id} "
            f"category={result.category} confidence={result.confidence:.2f} "
            f"latency={result.latency_ms}ms"
        )

        await update_call_in_db(payload.call_id, result_dict)

    except Exception as e:
        logger.error(f"Job processing error: {e}")
        raise


async def update_call_in_db(call_id: str, result: dict) -> None:
    try:
        import asyncpg
        db_url = os.environ.get("DATABASE_URL")
        if not db_url:
            return

        conn = await asyncpg.connect(db_url)
        try:
            await conn.execute(
                """UPDATE calls
                   SET classification = $1,
                       confidence = $2,
                       urgency_score = $3,
                       ai_summary = $4,
                       ai_suggested = $5,
                       escalated = true
                   WHERE id = $6""",
                result["category"],
                result["confidence"],
                result["urgency_score"],
                result["ai_summary"],
                result.get("suggested_response"),
                call_id,
            )
        finally:
            await conn.close()
    except Exception as e:
        logger.error(f"Failed to update call {call_id} in DB: {e}")


async def run_worker():
    redis = await get_redis()
    logger.info("🤖 AI Worker started, listening for classify jobs...")

    while True:
        try:
            job_raw = await redis.blpop(QUEUE_KEY, timeout=5)  # type: ignore
            if not job_raw:
                continue

            _, job_str = job_raw
            job_data = json.loads(job_str)

            retries = job_data.pop("_retries", 0)
            try:
                await process_job(redis, job_data)
            except Exception as e:
                if retries < MAX_RETRIES:
                    delay = RETRY_BACKOFF_MS[retries] / 1000
                    await asyncio.sleep(delay)
                    job_data["_retries"] = retries + 1
                    await redis.rpush(QUEUE_KEY, json.dumps(job_data))  # type: ignore
                    logger.warning(f"Retrying job (attempt {retries + 1}): {e}")
                else:
                    await redis.rpush(FAILED_KEY, json.dumps({**job_data, "error": str(e)}))  # type: ignore
                    logger.error(f"Job moved to dead letter queue after {MAX_RETRIES} retries")

        except asyncio.CancelledError:
            logger.info("Worker shutting down...")
            break
        except Exception as e:
            logger.error(f"Worker loop error: {e}")
            await asyncio.sleep(1)

    await redis.aclose()
