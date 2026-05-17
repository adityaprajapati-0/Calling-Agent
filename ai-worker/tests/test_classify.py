import pytest
import os
os.environ["TESTING"] = "true"
os.environ["REDIS_URL"] = "redis://localhost:6379"
os.environ["GEMMA_API_KEY"] = "test_key"

from fastapi.testclient import TestClient
from main import app

client = TestClient(app)


def test_health():
    response = client.get("/health")
    assert response.status_code == 200
    data = response.json()
    assert "status" in data
    assert "redis" in data
    assert "gemma" in data


def test_classify_sync_test_mode():
    response = client.post("/classify", json={
        "call_id": "00000000-0000-0000-0000-000000000001",
        "transcript": "Hi I'm calling about your car warranty",
        "caller_number": "+15551234567",
        "turn_count": 1,
    })
    assert response.status_code == 200
    data = response.json()
    assert "category" in data
    assert "confidence" in data
    assert "urgency_score" in data
    assert "action" in data


def test_classify_missing_transcript():
    response = client.post("/classify", json={
        "call_id": "00000000-0000-0000-0000-000000000002",
    })
    assert response.status_code == 422


def test_classify_transcript_too_long():
    response = client.post("/classify", json={
        "call_id": "00000000-0000-0000-0000-000000000003",
        "transcript": "x" * 6000,
    })
    assert response.status_code == 422
