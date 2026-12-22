"""
Audio-Visual Lip-Sync verification using speech RMS envelope correlation
against lower-face / mouth-region motion energy (OpenCV + optional MediaPipe).
"""

from __future__ import annotations

import logging
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from ml.audio_pipeline import preprocess_audio

logger = logging.getLogger(__name__)


@dataclass
class SyncAnalysisOutput:
    fake_probability: float
    provider_used: str
    segments: list[dict[str, Any]]
    reasons: list[str]
    indicators: dict[str, Any]
    duration_seconds: float


def _pearson(a: list[float], b: list[float]) -> float:
    n = min(len(a), len(b))
    if n < 5:
        return 0.0
    xa, xb = a[:n], b[:n]
    ma, mb = sum(xa) / n, sum(xb) / n
    num = sum((x - ma) * (y - mb) for x, y in zip(xa, xb))
    da = math.sqrt(sum((x - ma) ** 2 for x in xa))
    db = math.sqrt(sum((y - mb) ** 2 for y in xb))
    if da < 1e-8 or db < 1e-8:
        return 0.0
    return num / (da * db)


def analyze_av_sync_file(video_path: Path, model_id: str) -> SyncAnalysisOutput:
    """Measure lag & correlation between speech audio energy and mouth-region motion."""
    try:
        import cv2
        import numpy as np
    except ImportError:
        return SyncAnalysisOutput(
            fake_probability=0.5,
            provider_used="signal_av_sync",
            segments=[],
            reasons=["Lip-sync correlation requires OpenCV (`pip install -r backend/requirements-ml.txt`)."],
            indicators={"inference_backend": "unavailable", "sync_offset_ms": None},
            duration_seconds=0.0,
        )

    audio = preprocess_audio(video_path)
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise RuntimeError(f"Could not open video for AV-sync: {video_path.name}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    sample_rate_hz = 10.0  # 10 Hz envelopes (100 ms per step)
    step = max(1, int(round(fps / sample_rate_hz)))

    cascade = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
    motion_env: list[float] = []
    prev_mouth = None
    last_box = None
    idx = 0
    max_steps = 120  # up to 12 seconds analyzed rapidly

    while len(motion_env) < max_steps:
        cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
        ok, frame = cap.read()
        if not ok or frame is None:
            break
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        if last_box is None or len(motion_env) % 10 == 0:
            faces = cascade.detectMultiScale(gray, 1.15, 4, minSize=(48, 48))
            if len(faces) > 0:
                last_box = max(faces, key=lambda r: r[2] * r[3])

        if last_box is not None:
            x, y, w, h = last_box
            # Lower third of detected face box targets the mouth region
            my0 = min(gray.shape[0] - 1, y + int(h * 0.62))
            my1 = min(gray.shape[0], y + h)
            mx0 = min(gray.shape[1] - 1, x + int(w * 0.2))
            mx1 = min(gray.shape[1], x + int(w * 0.8))
            mouth = cv2.resize(gray[my0:my1, mx0:mx1], (64, 32))
        else:
            mh, mw = gray.shape[:2]
            mouth = cv2.resize(gray[int(mh * 0.55) : mh, int(mw * 0.25) : int(mw * 0.75)], (64, 32))

        if prev_mouth is not None:
            diff = float(np.mean(np.abs(mouth.astype(np.float32) - prev_mouth.astype(np.float32))) / 255.0)
            motion_env.append(diff)
        prev_mouth = mouth
        idx += step
        if total_frames > 0 and idx >= total_frames:
            break

    cap.release()

    # Build matching 10 Hz audio RMS envelope
    chunk = max(1, int(audio.sample_rate / sample_rate_hz))
    audio_env: list[float] = []
    for i in range(0, len(audio.samples) - chunk + 1, chunk):
        seg = audio.samples[i : i + chunk]
        audio_env.append(math.sqrt(sum(s * s for s in seg) / len(seg)))

    n = min(len(audio_env), len(motion_env))
    if n < 8:
        return SyncAnalysisOutput(
            fake_probability=0.5,
            provider_used="signal_av_sync",
            segments=[],
            reasons=["Clip is too short for reliable audio-visual synchronization scoring."],
            indicators={"inference_backend": "signal_av_sync", "sync_offset_ms": 0},
            duration_seconds=round(audio.duration_seconds, 2),
        )

    best_corr = -1.0
    best_lag = 0
    for lag in range(-4, 5):  # ±400 ms search
        if lag < 0:
            c = _pearson(audio_env[-lag:n], motion_env[: n + lag])
        elif lag > 0:
            c = _pearson(audio_env[: n - lag], motion_env[lag:n])
        else:
            c = _pearson(audio_env[:n], motion_env[:n])
        if c > best_corr:
            best_corr = c
            best_lag = lag

    offset_ms = best_lag * 100
    # Convert correlation & offset magnitude into manipulation risk [0..1]
    corr_risk = max(0.0, min(1.0, 0.78 - max(0.0, best_corr) * 0.85))
    lag_penalty = 0.20 if abs(offset_ms) >= 200 else (0.08 if abs(offset_ms) >= 100 else 0.0)
    final_risk = round(max(0.08, min(0.95, corr_risk + lag_penalty)), 4)

    label = "suspicious" if final_risk > 0.60 else ("inconclusive" if final_risk >= 0.40 else "normal")
    reason = (
        f"Speech-to-mouth correlation {best_corr:.2f} with estimated {offset_ms:+d} ms offset"
    )
    return SyncAnalysisOutput(
        fake_probability=final_risk,
        provider_used="signal_av_sync",
        segments=[
            {
                "modality": "av_sync",
                "start_sec": 0.0,
                "end_sec": round(min(audio.duration_seconds, n / sample_rate_hz), 2),
                "fake_score": final_risk,
                "label": label,
                "reason": reason,
            }
        ],
        reasons=[reason],
        indicators={
            "inference_backend": "signal_av_sync",
            "model_id": model_id,
            "sync_correlation": round(best_corr, 3),
            "sync_offset_ms": offset_ms,
            "windows_compared": n,
        },
        duration_seconds=round(audio.duration_seconds, 2),
    )
