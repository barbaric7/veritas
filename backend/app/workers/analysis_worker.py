import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.models.entities import AnalysisJob, AnalysisSegment, ModelConfig
from ml.inference_router import InferenceRouter


def _classify_verdict(
    fake_prob: float,
    low_thresh: float,
    high_thresh: float,
    segment_scores: list[float],
    quality_insufficient: bool = False,
) -> tuple[str, str, float]:
    """Return (job_status, verdict, confidence_score)."""
    if quality_insufficient:
        confidence = round(1.0 - abs(fake_prob - 0.5) * 2.0, 4)
        return "inconclusive", "inconclusive", confidence

    # Catch strong bimodal splicing even if the average lands inside the uncertainty band
    if len(segment_scores) >= 2:
        max_seg = max(segment_scores)
        min_seg = min(segment_scores)
        if max_seg >= 0.78 and min_seg <= 0.30 and (max_seg - min_seg) >= 0.45:
            return "completed", "likely_manipulated", round(max_seg, 4)

    if low_thresh <= fake_prob <= high_thresh:
        confidence = round(1.0 - abs(fake_prob - 0.5) * 2.0, 4)
        return "inconclusive", "inconclusive", confidence

    if fake_prob > high_thresh:
        # If some segments look normal while others spike, flag localized manipulation
        has_normal = any(s < low_thresh for s in segment_scores)
        has_spike = any(s > high_thresh for s in segment_scores)
        verdict = "likely_manipulated" if (has_normal and has_spike) else "likely_ai_generated"
        return "completed", verdict, round(fake_prob, 4)

    return "completed", "likely_authentic", round(1.0 - fake_prob, 4)


def process_analysis_job(job_id: str, session_factory: Optional[Callable[[], Session]] = None) -> None:
    """Execute multi-stage detection pipeline in a background worker."""
    factory = session_factory or SessionLocal
    db = factory()
    start_time = time.perf_counter()
    try:
        job = db.get(AnalysisJob, job_id)
        if not job:
            return

        job.status = "processing"
        db.commit()

        configs = {
            cfg.modality: cfg
            for cfg in db.scalars(select(ModelConfig).where(ModelConfig.is_active.is_(True))).all()
        }
        router = InferenceRouter()
        file_path = Path(job.file_path)

        reasons: list[str] = []
        indicators: dict[str, object] = {}
        versions: dict[str, object] = {}
        all_segments: list[dict] = []
        quality_insufficient = False

        if job.mode == "audio":
            cfg = configs.get("audio")
            model_id = cfg.model_id if cfg else "MelodyMachine/Deepfake-audio-detection-V2"
            provider = cfg.provider if cfg else "heuristic"
            low = cfg.inconclusive_low if cfg else 0.40
            high = cfg.inconclusive_high if cfg else 0.60

            res = router.analyze_audio(
                file_path,
                model_id=model_id,
                provider=provider,
                low_thresh=low,
                high_thresh=high,
            )
            job.audio_score = res.fake_probability
            job.duration_seconds = res.duration_seconds
            final_prob = res.fake_probability
            quality_insufficient = res.quality_insufficient
            reasons.extend(res.reasons)
            indicators["audio"] = res.indicators
            versions["audio"] = {
                "model_id": res.model_id,
                "provider": res.provider_used,
                "version": cfg.version if cfg else "1.0.0",
            }
            all_segments.extend(res.segments)

        elif job.mode == "video":
            cfg = configs.get("video")
            model_id = cfg.model_id if cfg else "prithivMLmods/deepfake-detector-model-v1"
            provider = cfg.provider if cfg else "heuristic"
            low = cfg.inconclusive_low if cfg else 0.40
            high = cfg.inconclusive_high if cfg else 0.60

            res = router.analyze_video(
                file_path,
                model_id=model_id,
                provider=provider,
                low_thresh=low,
                high_thresh=high,
            )
            job.video_score = res.fake_probability
            job.duration_seconds = res.duration_seconds
            final_prob = res.fake_probability
            quality_insufficient = res.quality_insufficient
            reasons.extend(res.reasons)
            indicators["video"] = res.indicators
            versions["video"] = {"model_id": res.model_id, "provider": res.provider_used, "version": cfg.version if cfg else "1.0.0"}
            all_segments.extend(res.segments)

        else:  # multimodal
            a_cfg = configs.get("audio")
            v_cfg = configs.get("video")
            s_cfg = configs.get("av_sync")

            a_low = a_cfg.inconclusive_low if a_cfg else 0.40
            a_high = a_cfg.inconclusive_high if a_cfg else 0.60
            try:
                a_res = router.analyze_audio(
                    file_path,
                    model_id=a_cfg.model_id if a_cfg else "MelodyMachine/Deepfake-audio-detection-V2",
                    provider=a_cfg.provider if a_cfg else "heuristic",
                    low_thresh=a_low,
                    high_thresh=a_high,
                )
            except Exception as audio_exc:
                from ml.inference_router import ModalityInferenceResult

                a_res = ModalityInferenceResult(
                    fake_probability=0.5,
                    provider_used="unavailable",
                    model_id=a_cfg.model_id if a_cfg else "MelodyMachine/Deepfake-audio-detection-V2",
                    segments=[],
                    reasons=[f"Audio track extraction skipped: {audio_exc}"],
                    indicators={"inference_backend": "unavailable", "error": str(audio_exc)},
                    duration_seconds=0.0,
                    quality_insufficient=False,
                )
            v_low = v_cfg.inconclusive_low if v_cfg else 0.40
            v_high = v_cfg.inconclusive_high if v_cfg else 0.60
            v_res = router.analyze_video(
                file_path,
                model_id=v_cfg.model_id if v_cfg else "prithivMLmods/deepfake-detector-model-v1",
                provider=v_cfg.provider if v_cfg else "heuristic",
                low_thresh=v_low,
                high_thresh=v_high,
            )
            s_res = router.analyze_av_sync(
                file_path,
                model_id=s_cfg.model_id if s_cfg else "syncnet_v2_mediapipe",
                provider=s_cfg.provider if s_cfg else "heuristic",
            )

            job.audio_score = a_res.fake_probability
            job.video_score = v_res.fake_probability
            job.sync_score = s_res.fake_probability
            job.duration_seconds = max(a_res.duration_seconds, v_res.duration_seconds)

            # Weighted late fusion across audio, video, and lip-sync verification
            final_prob = round(
                0.35 * a_res.fake_probability + 0.40 * v_res.fake_probability + 0.25 * s_res.fake_probability,
                4,
            )
            low = min(
                a_cfg.inconclusive_low if a_cfg else 0.40,
                v_cfg.inconclusive_low if v_cfg else 0.40,
            )
            high = max(
                a_cfg.inconclusive_high if a_cfg else 0.60,
                v_cfg.inconclusive_high if v_cfg else 0.60,
            )
            quality_insufficient = a_res.quality_insufficient or v_res.quality_insufficient

            reasons.extend(a_res.reasons + v_res.reasons + s_res.reasons)
            indicators = {"audio": a_res.indicators, "video": v_res.indicators, "av_sync": s_res.indicators}
            versions = {
                "audio": {"model_id": a_res.model_id, "provider": a_res.provider_used},
                "video": {"model_id": v_res.model_id, "provider": v_res.provider_used},
                "av_sync": {"model_id": s_res.model_id, "provider": s_res.provider_used},
            }
            all_segments.extend(a_res.segments + v_res.segments + s_res.segments)

        seg_scores = [float(seg["fake_score"]) for seg in all_segments]
        status_val, verdict_val, confidence = _classify_verdict(
            final_prob, low, high, seg_scores, quality_insufficient
        )

        if verdict_val == "inconclusive":
            reasons.append(
                f"Score ({final_prob:.2%}) fell within uncertainty band [{low:.0%}, {high:.0%}] or media quality was insufficient."
            )

        for seg in all_segments:
            db.add(
                AnalysisSegment(
                    job_id=job.id,
                    modality=seg["modality"],
                    start_sec=seg["start_sec"],
                    end_sec=seg["end_sec"],
                    fake_score=seg["fake_score"],
                    label=seg["label"],
                    reason=seg.get("reason", ""),
                    artifact_path=seg.get("artifact_path"),
                )
            )

        job.fake_probability = round(final_prob, 4)
        job.confidence_score = confidence
        job.verdict = verdict_val
        job.status = status_val
        job.summary_reasons_json = reasons
        job.technical_indicators_json = indicators
        job.model_versions_json = versions
        job.processing_time_ms = int((time.perf_counter() - start_time) * 1000)
        job.completed_at = datetime.now(timezone.utc)
        db.commit()

    except Exception as exc:
        db.rollback()
        failed_job = db.get(AnalysisJob, job_id)
        if failed_job:
            failed_job.status = "failed"
            failed_job.error_message = str(exc)
            failed_job.processing_time_ms = int((time.perf_counter() - start_time) * 1000)
            failed_job.completed_at = datetime.now(timezone.utc)
            db.commit()
    finally:
        db.close()
