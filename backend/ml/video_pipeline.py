"""
Video frame extraction, face-region screening, and temporal flicker detection.
Supports Hugging Face Router API (`hf_api`), sequential FP16 local inference (`local_gpu`),
and OpenCV/FFmpeg spatial-temporal signal analysis.
"""

from __future__ import annotations

import logging
import math
import subprocess
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

import httpx

from ml.audio_pipeline import resolve_ffmpeg_binary

logger = logging.getLogger(__name__)
HF_ROUTER_BASE = "https://router.huggingface.co/hf-inference/models"


@dataclass
class FrameSample:
    timestamp_sec: float
    image_bytes: bytes  # JPEG bytes (face crop when detected, else full frame)
    face_detected: bool
    spatial_risk: float
    reason: str


@dataclass
class VideoAnalysisOutput:
    fake_probability: float
    provider_used: str
    segments: list[dict[str, Any]]
    reasons: list[str]
    indicators: dict[str, Any]
    duration_seconds: float
    quality_insufficient: bool


def _clamp(v: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, v))


def _call_hf_image(model_id: str, jpeg_bytes: bytes, hf_token: str) -> Optional[float]:
    if not hf_token:
        return None
    url = f"{HF_ROUTER_BASE}/{model_id}"
    headers = {"Authorization": f"Bearer {hf_token}", "Content-Type": "image/jpeg"}
    for attempt in range(2):
        try:
            with httpx.Client(timeout=30.0) as client:
                resp = client.post(url, headers=headers, content=jpeg_bytes)
            if resp.status_code == 200:
                preds = resp.json()
                if isinstance(preds, list):
                    for p in preds:
                        lbl = str(p.get("label", "")).lower()
                        sc = float(p.get("score", 0.0))
                        if any(k in lbl for k in ("fake", "deepfake", "ai", "synthetic", "manipulated", "label_1")):
                            return _clamp(sc)
                    for p in preds:
                        lbl = str(p.get("label", "")).lower()
                        sc = float(p.get("score", 0.0))
                        if any(k in lbl for k in ("real", "authentic", "human", "label_0")):
                            return _clamp(1.0 - sc)
                return None
            if resp.status_code == 503 and attempt == 0:
                time.sleep(3.0)
                continue
            return None
        except Exception as exc:
            logger.warning("HF video frame call failed: %s", exc)
            return None
    return None


def _extract_frames_opencv(video_path: Path, max_frames: int = 16) -> tuple[list[FrameSample], float, int]:
    """Extract evenly spaced frames, detect faces, and compute real sharpness/boundary metrics."""
    import cv2
    import numpy as np

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise RuntimeError(f"Could not open video stream: {video_path.name}")

    fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    duration = total_frames / float(fps) if total_frames > 0 and fps > 0 else 0.0

    cascade_path = cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
    face_cascade = cv2.CascadeClassifier(cascade_path)

    indices = (
        [int(round(i * (total_frames - 1) / max(1, max_frames - 1))) for i in range(min(max_frames, total_frames))]
        if total_frames > 0
        else list(range(0, max_frames * 10, 10))
    )

    samples: list[FrameSample] = []
    prev_face_gray = None
    faces_found = 0

    for idx in indices:
        cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
        ok, frame = cap.read()
        if not ok or frame is None:
            continue

        ts = round(idx / float(fps) if fps > 0 else len(samples) * 0.5, 2)
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        faces = face_cascade.detectMultiScale(gray, scaleFactor=1.15, minNeighbors=4, minSize=(48, 48))

        if len(faces) > 0:
            faces_found += 1
            x, y, w, h = max(faces, key=lambda r: r[2] * r[3])
            pad = int(0.18 * max(w, h))
            x0, y0 = max(0, x - pad), max(0, y - pad)
            x1, y1 = min(frame.shape[1], x + w + pad), min(frame.shape[0], y + h + pad)
            roi = frame[y0:y1, x0:x1]
            face_gray = gray[y0:y1, x0:x1]
            face_detected = True
        else:
            roi = frame
            face_gray = gray
            face_detected = False

        # Resize ROI to 256px max edge for fast API/local inference
        rh, rw = roi.shape[:2]
        scale = min(1.0, 256.0 / max(1, max(rh, rw)))
        if scale < 1.0:
            roi = cv2.resize(roi, (max(1, int(rw * scale)), max(1, int(rh * scale))))
            face_gray = cv2.resize(face_gray, (128, 128))
        else:
            face_gray = cv2.resize(face_gray, (128, 128))

        # Spatial forensic indicators: Laplacian sharpness, inner-vs-border texture mismatch, temporal flicker
        lap_var = float(cv2.Laplacian(face_gray, cv2.CV_64F).var())
        inner = face_gray[24:104, 24:104]
        inner_lap = float(cv2.Laplacian(inner, cv2.CV_64F).var())
        blend_ratio = abs(lap_var - inner_lap) / max(1.0, lap_var + inner_lap)

        flicker = 0.0
        if prev_face_gray is not None:
            flicker = float(np.mean(np.abs(face_gray.astype(np.float32) - prev_face_gray.astype(np.float32))) / 255.0)
        prev_face_gray = face_gray

        risk = 0.22
        reasons = []
        if face_detected and lap_var < 35.0:
            risk += 0.22
            reasons.append(f"Over-smoothed facial texture (sharpness {lap_var:.1f})")
        if face_detected and blend_ratio > 0.32:
            risk += 0.20
            reasons.append(f"Sharpness mismatch across face boundary (ratio {blend_ratio:.2f})")
        if flicker > 0.14:
            risk += 0.16
            reasons.append(f"High frame-to-frame luminance flicker ({flicker:.2f})")
        if not reasons:
            reasons.append("Spatial sharpness and temporal consistency within normal range")

        ok_enc, buf = cv2.imencode(".jpg", roi, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
        if not ok_enc:
            continue

        samples.append(
            FrameSample(
                timestamp_sec=ts,
                image_bytes=buf.tobytes(),
                face_detected=face_detected,
                spatial_risk=_clamp(risk, 0.05, 0.95),
                reason=reasons[0],
            )
        )

    cap.release()
    if duration <= 0.0 and samples:
        duration = max(s.timestamp_sec for s in samples) + 0.5
    return samples, round(duration, 2), faces_found


def _extract_frames_ffmpeg_fallback(video_path: Path, max_frames: int = 8) -> tuple[list[FrameSample], float]:
    """Extract JPEG frames via FFmpeg/imageio-ffmpeg when OpenCV is not installed."""
    ffmpeg_bin = resolve_ffmpeg_binary()
    if not ffmpeg_bin:
        raise RuntimeError(
            "Video analysis requires OpenCV (`pip install -r backend/requirements-ml.txt`) "
            "or FFmpeg (`pip install imageio-ffmpeg`)."
        )
    with tempfile.TemporaryDirectory(prefix="veritas_vid_") as tmp_dir:
        pattern = str(Path(tmp_dir) / "frame_%03d.jpg")
        cmd = [
            ffmpeg_bin,
            "-y",
            "-i",
            str(video_path),
            "-vf",
            "fps=1,scale=256:-1",
            "-frames:v",
            str(max_frames),
            pattern,
        ]
        subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        jpegs = sorted(Path(tmp_dir).glob("frame_*.jpg"))
        samples = [
            FrameSample(
                timestamp_sec=float(i),
                image_bytes=p.read_bytes(),
                face_detected=False,
                spatial_risk=0.35,
                reason="Frame extracted via FFmpeg for neural classification",
            )
            for i, p in enumerate(jpegs)
        ]
    return samples, float(len(samples))


def analyze_video_file(
    video_path: Path,
    model_id: str,
    provider: str,
    hf_token: str,
    low_thresh: float = 0.40,
    high_thresh: float = 0.60,
) -> VideoAnalysisOutput:
    """Run multi-stage video deepfake analysis across sampled frames."""
    try:
        samples, duration, faces_found = _extract_frames_opencv(video_path, max_frames=16)
        extractor = "opencv_haar"
    except ImportError:
        samples, duration = _extract_frames_ffmpeg_fallback(video_path, max_frames=8)
        faces_found = 0
        extractor = "ffmpeg"

    if not samples:
        return VideoAnalysisOutput(
            fake_probability=0.5,
            provider_used="signal_spatial",
            segments=[],
            reasons=["No decodable video frames were found in the uploaded file."],
            indicators={"extractor": extractor, "sampled_frames": 0, "faces_detected": 0},
            duration_seconds=0.0,
            quality_insufficient=True,
        )

    deep_scores: dict[int, float] = {}
    provider_used = "signal_spatial"

    if provider == "hf_api" and hf_token:
        for i, s in enumerate(samples[:8]):
            sc = _call_hf_image(model_id, s.image_bytes, hf_token)
            if sc is not None:
                deep_scores[i] = round(sc, 4)
        if deep_scores:
            provider_used = "hf_api"
    elif provider == "local_gpu":
        try:
            import io
            import torch
            from PIL import Image
            from transformers import AutoImageProcessor, AutoModelForImageClassification

            use_cuda = torch.cuda.is_available()
            device = "cuda" if use_cuda else "cpu"
            dtype = torch.float16 if use_cuda else torch.float32
            proc = AutoImageProcessor.from_pretrained(model_id)
            model = AutoModelForImageClassification.from_pretrained(model_id, torch_dtype=dtype).to(device)
            model.eval()
            id2label = getattr(model.config, "id2label", {}) or {}
            with torch.inference_mode():
                for i, s in enumerate(samples):
                    img = Image.open(io.BytesIO(s.image_bytes)).convert("RGB")
                    inp = proc(images=img, return_tensors="pt")
                    inp = {k: v.to(device=device, dtype=dtype if v.is_floating_point() else v.dtype) for k, v in inp.items()}
                    probs = torch.softmax(model(**inp).logits.float(), dim=-1).squeeze(0).tolist()
                    fake_p = None
                    for idx, p in enumerate(probs):
                        lbl = str(id2label.get(idx, "")).lower()
                        if any(k in lbl for k in ("fake", "deepfake", "ai", "synthetic", "label_1")):
                            fake_p = float(p)
                            break
                    if fake_p is not None:
                        deep_scores[i] = round(_clamp(fake_p), 4)
            del model, proc
            if use_cuda:
                torch.cuda.empty_cache()
            if deep_scores:
                provider_used = "local_gpu"
        except Exception as exc:
            logger.warning("local_gpu video inference unavailable: %s", exc)

    segments: list[dict[str, Any]] = []
    frame_scores: list[float] = []
    step_dur = round(duration / max(1, len(samples)), 2)

    for i, s in enumerate(samples):
        deep_p = deep_scores.get(i)
        if deep_p is not None:
            fused = round(0.80 * deep_p + 0.20 * s.spatial_risk, 4)
            reason = f"Frame model ({provider_used}): {deep_p:.1%} · {s.reason}"
        else:
            fused = s.spatial_risk
            reason = s.reason
        label = "suspicious" if fused > high_thresh else ("inconclusive" if fused >= low_thresh else "normal")
        frame_scores.append(fused)
        segments.append(
            {
                "modality": "video",
                "start_sec": s.timestamp_sec,
                "end_sec": round(min(duration, s.timestamp_sec + max(0.5, step_dur)), 2),
                "fake_score": fused,
                "label": label,
                "reason": reason,
            }
        )

    mean_sc = sum(frame_scores) / len(frame_scores)
    peak_sc = max(frame_scores)
    final_prob = round(0.70 * mean_sc + 0.30 * peak_sc, 4)

    quality_insufficient = extractor == "opencv_haar" and faces_found == 0
    reasons: list[str] = []
    if quality_insufficient:
        reasons.append("No clear frontal face was detected across sampled frames.")
    if provider_used in {"hf_api", "local_gpu"}:
        reasons.append(f"Frame classifier ({model_id}) scored {len(deep_scores)}/{len(samples)} frames via {provider_used}.")
    else:
        reasons.append(f"Analyzed {len(samples)} frames for facial sharpness, boundary blending, and temporal flicker.")

    return VideoAnalysisOutput(
        fake_probability=final_prob,
        provider_used=provider_used,
        segments=segments,
        reasons=reasons,
        indicators={
            "inference_backend": provider_used,
            "extractor": extractor,
            "sampled_frames": len(samples),
            "faces_detected": faces_found,
        },
        duration_seconds=duration,
        quality_insufficient=quality_insufficient,
    )
