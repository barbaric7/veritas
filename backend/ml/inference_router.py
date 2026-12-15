"""
Hardware-efficient ML inference router for Veritas.

Supports:
1. `hf_api`    - Serverless HTTP inference via Hugging Face Router (0 GB local VRAM).
2. `local_gpu` - Lazy sequential FP16 inference designed for 4GB VRAM GPUs (e.g. RTX 3050).
3. `heuristic` - Deterministic lightweight fallback for Phase 1 skeleton & offline smoke tests.
"""

from __future__ import annotations

import hashlib
import logging
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)

HF_ROUTER_BASE = "https://router.huggingface.co/hf-inference/models"


@dataclass
class ModalityInferenceResult:
    fake_probability: float
    provider_used: str
    model_id: str
    segments: list[dict[str, Any]]
    reasons: list[str]
    indicators: dict[str, Any]
    duration_seconds: float = 0.0
    quality_insufficient: bool = False


class InferenceRouter:
    """Routes audio, video, and AV-sync inference to API or 4GB-VRAM-friendly local engines."""

    def __init__(self, hf_token: Optional[str] = None, global_mode: Optional[str] = None):
        self.hf_token = (hf_token if hf_token is not None else settings.HF_API_TOKEN).strip()
        self.global_mode = global_mode or settings.INFERENCE_MODE

    def resolve_provider(self, configured_provider: str) -> str:
        if self.global_mode in {"hf_api", "local_gpu", "heuristic"}:
            target = self.global_mode
        else:
            target = configured_provider

        if target == "hf_api" and not self.hf_token:
            logger.info("HF_API_TOKEN missing; falling back from hf_api to heuristic/local.")
            return "heuristic"
        return target

    def call_hf_binary_inference(self, model_id: str, file_path: Path) -> Optional[list[dict[str, Any]]]:
        """Send raw media bytes to Hugging Face Router Inference API."""
        if not self.hf_token:
            return None

        url = f"{HF_ROUTER_BASE}/{model_id}"
        headers = {"Authorization": f"Bearer {self.hf_token}"}
        try:
            payload = file_path.read_bytes()
            with httpx.Client(timeout=45.0) as client:
                response = client.post(url, headers=headers, content=payload)
            if response.status_code == 200:
                data = response.json()
                if isinstance(data, list):
                    return data
            logger.warning("HF Router %s returned %s: %s", model_id, response.status_code, response.text[:200])
        except Exception as exc:
            logger.warning("HF Router call failed for %s: %s", model_id, exc)
        return None

    @staticmethod
    def parse_fake_score(predictions: list[dict[str, Any]]) -> Optional[float]:
        """Extract probability of fake/spoof class from HF classification output."""
        fake_keywords = ("fake", "spoof", "ai", "synthetic", "manipulated", "deepfake", "label_1")
        real_keywords = ("real", "bona", "authentic", "human", "genuine", "label_0")

        for item in predictions:
            label = str(item.get("label", "")).lower()
            score = float(item.get("score", 0.0))
            if any(k in label for k in fake_keywords):
                return max(0.0, min(1.0, score))
        for item in predictions:
            label = str(item.get("label", "")).lower()
            score = float(item.get("score", 0.0))
            if any(k in label for k in real_keywords):
                return max(0.0, min(1.0, 1.0 - score))
        return None

    @staticmethod
    def _release_vram() -> None:
        """Free CUDA cache between sequential stages to keep peak memory under 4GB."""
        try:
            import torch

            if torch.cuda.is_available():
                torch.cuda.empty_cache()
        except ImportError:
            pass

    @staticmethod
    def _file_fingerprint_score(file_path: Path, salt: str) -> float:
        """Deterministic [0.15, 0.85] placeholder score for Phase 1 pipeline verification."""
        digest = hashlib.sha256(f"{file_path.name}:{file_path.stat().st_size}:{salt}".encode()).hexdigest()
        val = int(digest[:8], 16) / 0xFFFFFFFF
        return round(0.15 + val * 0.70, 4)

    def analyze_audio(self, file_path: Path, model_id: str, provider: str) -> ModalityInferenceResult:
        resolved = self.resolve_provider(provider)
        if resolved == "hf_api":
            preds = self.call_hf_binary_inference(model_id, file_path)
            parsed = self.parse_fake_score(preds) if preds else None
            if parsed is not None:
                label = "suspicious" if parsed >= 0.6 else ("inconclusive" if parsed >= 0.4 else "normal")
                return ModalityInferenceResult(
                    fake_probability=round(parsed, 4),
                    provider_used="hf_api",
                    model_id=model_id,
                    segments=[
                        {
                            "modality": "audio",
                            "start_sec": 0.0,
                            "end_sec": 4.0,
                            "fake_score": round(parsed, 4),
                            "label": label,
                            "reason": "Hugging Face Wav2Vec2 inference classification",
                        }
                    ],
                    reasons=[f"Audio classifier ({model_id}) returned fake score {parsed:.2%}"],
                    indicators={"inference_backend": "hf_api", "raw_predictions": preds},
                    duration_seconds=4.0,
                )

        # Fallback / Phase 1 pipeline stub (Phase 2 replaces this with FFmpeg + VAD + sliding window)
        score = self._file_fingerprint_score(file_path, "audio")
        seg_label = "suspicious" if score >= 0.6 else ("inconclusive" if score >= 0.4 else "normal")
        self._release_vram()
        return ModalityInferenceResult(
            fake_probability=score,
            provider_used="heuristic",
            model_id=model_id,
            segments=[
                {
                    "modality": "audio",
                    "start_sec": 0.0,
                    "end_sec": 4.0,
                    "fake_score": score,
                    "label": seg_label,
                    "reason": "Phase 1 pipeline placeholder (enable Phase 2 FFmpeg+VAD or set HF_API_TOKEN)",
                }
            ],
            reasons=["Audio pipeline executed in lightweight heuristic mode (no HF_API_TOKEN or local weights loaded)"],
            indicators={"inference_backend": "heuristic", "note": "Configure HF_API_TOKEN or install ML extras for Phase 2"},
            duration_seconds=4.0,
        )

    def analyze_video(self, file_path: Path, model_id: str, provider: str) -> ModalityInferenceResult:
        # Phase 3 will extract face crops via OpenCV + MediaPipe before calling hf_api/local_gpu FP16
        score = self._file_fingerprint_score(file_path, "video")
        seg_label = "suspicious" if score >= 0.6 else ("inconclusive" if score >= 0.4 else "normal")
        self._release_vram()
        return ModalityInferenceResult(
            fake_probability=score,
            provider_used="heuristic",
            model_id=model_id,
            segments=[
                {
                    "modality": "video",
                    "start_sec": 0.0,
                    "end_sec": 5.0,
                    "fake_score": score,
                    "label": seg_label,
                    "reason": "Phase 1 video placeholder (Phase 3 adds MediaPipe face crop + SigLIP/Grad-CAM)",
                }
            ],
            reasons=["Video frame pipeline executed in lightweight heuristic mode"],
            indicators={"inference_backend": "heuristic", "sampled_frames": 0},
            duration_seconds=5.0,
        )

    def analyze_av_sync(self, file_path: Path, model_id: str, provider: str) -> ModalityInferenceResult:
        score = self._file_fingerprint_score(file_path, "av_sync")
        seg_label = "suspicious" if score >= 0.6 else ("inconclusive" if score >= 0.4 else "normal")
        self._release_vram()
        return ModalityInferenceResult(
            fake_probability=score,
            provider_used="heuristic",
            model_id=model_id,
            segments=[
                {
                    "modality": "av_sync",
                    "start_sec": 0.0,
                    "end_sec": 5.0,
                    "fake_score": score,
                    "label": seg_label,
                    "reason": "Phase 1 AV-sync placeholder (Phase 3 adds MediaPipe mouth ROI + SyncNet)",
                }
            ],
            reasons=["Audio-video synchronization check executed in lightweight heuristic mode"],
            indicators={"inference_backend": "heuristic", "sync_offset_frames": 0},
            duration_seconds=5.0,
        )
