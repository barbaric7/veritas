import io
import math
from pathlib import Path
import struct
import wave

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.config import settings
from app.core.database import Base, get_db
from app.main import app
from app.services.seed import seed_initial_data
from app.workers import analysis_worker


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_path = tmp_path / "test_veritas.db"
    test_engine = create_engine(
        f"sqlite:///{db_path}", connect_args={"check_same_thread": False}, future=True
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine, future=True)
    Base.metadata.create_all(bind=test_engine)

    db = TestingSessionLocal()
    seed_initial_data(db)
    db.close()

    def override_get_db():
        session = TestingSessionLocal()
        try:
            yield session
        finally:
            session.close()

    monkeypatch.setattr(settings, "STORAGE_DIR", str(tmp_path / "storage"))
    monkeypatch.setattr(analysis_worker, "SessionLocal", TestingSessionLocal)
    app.dependency_overrides[get_db] = override_get_db

    with TestClient(app) as test_client:
        yield test_client

    app.dependency_overrides.clear()
    test_engine.dispose()


def test_health_and_seeded_logins(client: TestClient):
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"

    user_login = client.post(
        "/api/auth/login",
        json={"email": settings.SEED_USER_EMAIL, "password": settings.SEED_USER_PASSWORD},
    )
    assert user_login.status_code == 200
    user_token = user_login.json()["access_token"]

    # Regular user cannot access admin endpoints
    forbidden = client.get("/api/admin/monitoring", headers={"Authorization": f"Bearer {user_token}"})
    assert forbidden.status_code == 403

    admin_login = client.post(
        "/api/auth/login",
        json={"email": settings.SEED_ADMIN_EMAIL, "password": settings.SEED_ADMIN_PASSWORD},
    )
    assert admin_login.status_code == 200
    admin_token = admin_login.json()["access_token"]

    monitoring = client.get("/api/admin/monitoring", headers={"Authorization": f"Bearer {admin_token}"})
    assert monitoring.status_code == 200
    assert monitoring.json()["total_jobs"] == 0


def _make_sample_wav_bytes(duration_sec: float = 2.5, sr: int = 16000) -> bytes:
    buf = io.BytesIO()
    n_samples = int(duration_sec * sr)
    frames = [
        max(-32768, min(32767, int(0.5 * (0.5 + 0.5 * math.sin(2.0 * math.pi * 2.5 * (i / sr))) * math.sin(2.0 * math.pi * 220.0 * (i / sr)) * 32767)))
        for i in range(n_samples)
    ]
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(struct.pack(f"<{len(frames)}h", *frames))
    return buf.getvalue()


def test_audio_upload_and_history_flow(client: TestClient):
    reg = client.post(
        "/api/auth/register",
        json={"email": "analyst@example.com", "full_name": "Test Analyst", "password": "Password123!"},
    )
    assert reg.status_code == 201
    token = reg.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    upload = client.post(
        "/api/analyses",
        headers=headers,
        data={"mode": "audio"},
        files={"file": ("sample.wav", _make_sample_wav_bytes(), "audio/wav")},
    )
    assert upload.status_code == 202
    job_id = upload.json()["id"]

    detail = client.get(f"/api/analyses/{job_id}", headers=headers)
    assert detail.status_code == 200
    body = detail.json()
    assert body["status"] in {"completed", "inconclusive"}
    assert body["verdict"] in {
        "likely_authentic",
        "likely_ai_generated",
        "likely_manipulated",
        "inconclusive",
    }
    assert len(body["segments"]) >= 1
    assert len(body["technical_indicators_json"]["audio"]["waveform_peaks"]) > 0

    media_res = client.get(f"/api/analyses/{job_id}/media", headers=headers)
    assert media_res.status_code == 200

    history = client.get("/api/analyses", headers=headers)
    assert history.status_code == 200
    assert len(history.json()) == 1
