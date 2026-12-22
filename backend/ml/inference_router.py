"""
Hardware-efficient ML inference router for Veritas.

Supports:
1. `hf_api`          - Serverless HTTP inference via Hugging Face Router (0 GB local VRAM).
2. `local_gpu`       - Lazy sequential FP16 inference designed for 4GB VRAM GPUs (e.g. RTX 3050).
3. `signal_acoustic` - Real signal-level acoustic & spectral fallback (no PyTorch or API token needed).
4. `heuristic`       - Lightweight Phase 1 fallback for video/av_sync until Phase 3 is added.
"""

from __future__ import annotations

import hashlib
import logging
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Optional

import httpx

from app.core.config import settings
from ml.audio_pipeline import (
    AudioWindow,
    build_sliding_windows,
    compute_vad_and_quality,
    compute_waveform_peaks,
    encode_wav_bytes,
    extract_acoustic_features,
    preprocess_audio,
    score_acoustic_anomalies,
)
from ml.sync_pipeline import analyze_av_sync_file
from ml.video_pipeline import analyze_video_file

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
            logger.info("HF_API_TOKEN missing; falling back from hf_api to signal_acoustic/heuristic.")
            return "heuristic"
        return target

    def call_hf_audio_bytes(
        self, model_id: str, wav_bytes: bytes, max_retries: int = 2
    ) -> Optional[list[dict[str, Any]]]:
        """POST 16kHz mono WAV bytes to Hugging Face Router with 503 cold-start retry."""
        if not self.hf_token:
            return None

        url = f"{HF_ROUTER_BASE}/{model_id}"
        headers = {
            "Authorization": f"Bearer {self.hf_token}",
            "Content-Type": "audio/wav",
        }
        for attempt in range(max_retries + 1):
            try:
                with httpx.Client(timeout=45.0) as client:
                    response = client.post(url, headers=headers, content=wav_bytes)
                if response.status_code == 200:
                    data = response.json()
                    if isinstance(data, list):
                        return data
                    return None
                if response.status_code == 503 and attempt < max_retries:
                    try:
                        est = float(response.json().get("estimated_time", 4.0))
                    except Exception:
                        est = 4.0
                    time.sleep(min(max(est, 1.0), 8.0))
                    continue
                logger.warning(
                    "HF Router %s returned %s: %s",
                    model_id,
                    response.status_code,
                    response.text[:200],
                )
                return None
            except Exception as exc:
                logger.warning("HF Router call failed for %s: %s", model_id, exc)
                return None
        return None

    def _run_local_wav2vec2(
        self, model_id: str, windows: list[AudioWindow], sample_rate: int
    ) -> Optional[dict[int, float]]:
        """
        Lazy sequential FP16 Wav2Vec2 inference tailored for 4GB VRAM (RTX 3050).
        Loads model once, scores windows inside inference_mode(), then frees VRAM immediately.
        """
        try:
            import torch
            from transformers import AutoModelForAudioClassification, AutoProcessor
        except ImportError:
            logger.info("torch/transformers not installed; skipping local_gpu audio inference.")
            return None

        model = None
        processor = None
        scores: dict[int, float] = {}
        try:
            use_cuda = torch.cuda.is_available()
            device = "cuda" if use_cuda else "cpu"
            dtype = torch.float16 if use_cuda else torch.float32

            processor = AutoProcessor.from_pretrained(model_id)
            model = AutoModelForAudioClassification.from_pretrained(
                model_id, torch_dtype=dtype
            ).to(device)
            model.eval()
            id2label = getattr(model.config, "id2label", {}) or {}

            with torch.inference_mode():
                for win in windows:
                    inputs = processor(
                        win.samples,
                        sampling_rate=sample_rate,
                        return_tensors="pt",
                        padding=True,
                    )
                    inputs = {
                        k: v.to(device=device, dtype=dtype if v.is_floating_point() else v.dtype)
                        for k, v in inputs.items()
                    }
                    logits = model(**inputs).logits
                    probs = torch.softmax(logits.float(), dim=-1).squeeze(0).tolist()
                    preds = [
                        {"label": str(id2label.get(i, f"label_{i}")), "score": float(p)}
                        for i, p in enumerate(probs)
                    ]
                    fake_prob = self.parse_fake_score(preds)
                    if fake_prob is not None:
                        scores[win.index] = round(fake_prob, 4)
            return scores or None
        except Exception as exc:
            logger.warning("local_gpu audio inference failed for %s: %s", model_id, exc)
            return None
        finally:
            del model
            del processor
            self._release_vram()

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
        """Deterministic [0.15, 0.85] placeholder score for Phase 3 video/sync stubs."""
        digest = hashlib.sha256(f"{file_path.name}:{file_path.stat().st_size}:{salt}".encode()).hexdigest()
        val = int(digest[:8], 16) / 0xFFFFFFFF
        return round(0.15 + val * 0.70, 4)

    @staticmethod
    def _label_score(score: float, low_thresh: float, high_thresh: float) -> str:
        if score > high_thresh:
            return "suspicious"
        if score >= low_thresh:
            return "inconclusive"
        return "normal"

    def analyze_audio(
        self,
        file_path: Path,
        model_id: str,
        provider: str,
        low_thresh: float = 0.40,
        high_thresh: float = 0.60,
    ) -> ModalityInferenceResult:
        """
        Phase 2 Multi-Stage Audio Deepfake Pipeline:
        Stage 1: Preprocess to 16 kHz mono + VAD & SNR Quality Gate
        Stage 2: Global acoustic/spectral feature extraction + waveform peaks
        Stage 3: Sliding-window deep inference (hf_api / local_gpu FP16) or signal fallback
        Stage 4: Per-window & overall ensemble risk aggregation
        """
        audio = preprocess_audio(file_path)
        quality = compute_vad_and_quality(audio)
        global_features = extract_acoustic_features(audio.samples, audio.sample_rate)
        global_acoustic_score, global_acoustic_reasons = score_acoustic_anomalies(
            global_features, quality.speech_ratio
        )
        waveform_peaks = compute_waveform_peaks(audio.samples, num_bars=120)
        windows = build_sliding_windows(audio, window_sec=4.0, stride_sec=2.0)

        resolved = self.resolve_provider(provider)
        deep_scores: dict[int, float] = {}
        provider_used = "signal_acoustic"

        if not quality.quality_insufficient and windows:
            if resolved == "hf_api":
                for win in windows:
                    wav_bytes = encode_wav_bytes(win.samples, audio.sample_rate)
                    preds = self.call_hf_audio_bytes(model_id, wav_bytes)
                    parsed = self.parse_fake_score(preds) if preds else None
                    if parsed is not None:
                        deep_scores[win.index] = round(parsed, 4)
                if deep_scores:
                    provider_used = "hf_api"
            elif resolved == "local_gpu":
                local_res = self._run_local_wav2vec2(model_id, windows, audio.sample_rate)
                if local_res:
                    deep_scores = local_res
                    provider_used = "local_gpu"

        segments: list[dict[str, Any]] = []
        window_scores: list[float] = []
        reasons: list[str] = []

        if quality.quality_insufficient:
            reasons.append(
                f"Quality gate flagged audio ({', '.join(quality.quality_flags)}); marking as inconclusive."
            )

        for win in windows:
            deep_p = deep_scores.get(win.index)
            if deep_p is not None:
                # Ensemble blend: 80% deep representation model + 20% acoustic anomaly signal
                fused = round(0.80 * deep_p + 0.20 * win.acoustic_score, 4)
                reason_text = (
                    f"Deep model ({provider_used}): {deep_p:.1%} | "
                    f"Acoustic: {win.acoustic_score:.1%} — {win.acoustic_reasons[0]}"
                )
            else:
                fused = win.acoustic_score
                reason_text = f"Signal-level acoustic analysis: {win.acoustic_reasons[0]}"

            label = "inconclusive" if quality.quality_insufficient else self._label_score(fused, low_thresh, high_thresh)
            window_scores.append(fused)
            segments.append(
                {
                    "modality": "audio",
                    "start_sec": win.start_sec,
                    "end_sec": win.end_sec,
                    "fake_score": fused,
                    "label": label,
                    "reason": reason_text,
                }
            )

        if not window_scores:
            final_prob = global_acoustic_score
        else:
            # Blend mean and peak window score slightly to preserve localized manipulation sensitivity
            mean_score = sum(window_scores) / len(window_scores)
            peak_score = max(window_scores)
            final_prob = round(0.70 * mean_score + 0.30 * peak_score, 4)

        if provider_used in {"hf_api", "local_gpu"}:
            deep_avg = sum(deep_scores.values()) / len(deep_scores)
            reasons.append(
                f"Pretrained classifier ({model_id}) via {provider_used} scored "
                f"{len(deep_scores)}/{len(windows)} windows (avg {deep_avg:.1%} fake)."
            )
        else:
            reasons.append(
                "Analyzed via acoustic and spectral signal engine "
                "(set HF_API_TOKEN or install requirements-ml.txt to enable neural Wav2Vec2 scoring)."
            )

        # Surface up to 3 strongest acoustic explanations
        for r in global_acoustic_reasons[:3]:
            reasons.append(r)

        if len(window_scores) >= 2:
            spread = max(window_scores) - min(window_scores)
            if spread >= 0.35:
                reasons.append(
                    f"High segment variance ({spread:.1%} spread across windows) indicates possible partial splicing or voice editing."
                )

        indicators: dict[str, Any] = {
            "inference_backend": provider_used,
            "preprocessing_method": audio.preprocessing_method,
            "sample_rate": audio.sample_rate,
            "original_sample_rate": audio.original_sample_rate,
            "original_channels": audio.original_channels,
            "deep_model_windows_scored": len(deep_scores),
            "total_windows": len(windows),
            "quality": quality.to_dict(),
            "acoustic_features": global_features,
            "waveform_peaks": waveform_peaks,
        }

        return ModalityInferenceResult(
            fake_probability=final_prob,
            provider_used=provider_used,
            model_id=model_id,
            segments=segments,
            reasons=reasons,
            indicators=indicators,
            duration_seconds=round(audio.duration_seconds, 2),
            quality_insufficient=quality.quality_insufficient,
        )

    def analyze_video(
        self,
        file_path: Path,
        model_id: str,
        provider: str,
        low_thresh: float = 0.40,
        high_thresh: float = 0.60,
    ) -> ModalityInferenceResult:
        resolved = self.resolve_provider(provider)
        res = analyze_video_file(
            video_path=file_path,
            model_id=model_id,
            provider=resolved,
            hf_token=self.hf_token,
            low_thresh=low_thresh,
            high_thresh=high_thresh,
        )
        self._release_vram()
        return ModalityInferenceResult(
            fake_probability=res.fake_probability,
            provider_used=res.provider_used,
            model_id=model_id,
            segments=res.segments,
            reasons=res.reasons,
            indicators=res.indicators,
            duration_seconds=res.duration_seconds,
            quality_insufficient=res.quality_insufficient,
        )

    def analyze_av_sync(self, file_path: Path, model_id: str, provider: str) -> ModalityInferenceResult:
        res = analyze_av_sync_file(video_path=file_path, model_id=model_id)
        self._release_vram()
        return ModalityInferenceResult(
            fake_probability=res.fake_probability,
            provider_used=res.provider_used,
            model_id=model_id,
            segments=res.segments,
            reasons=res.reasons,
            indicators=res.indicators,
            duration_seconds=res.duration_seconds,
        )
