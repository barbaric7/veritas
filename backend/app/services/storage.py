import shutil
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.entities import AnalysisJob, SystemSetting

ALLOWED_AUDIO_EXTENSIONS = {".wav", ".mp3", ".m4a", ".flac", ".ogg", ".webm"}
ALLOWED_VIDEO_EXTENSIONS = {".mp4", ".mov", ".avi", ".mkv", ".webm"}


def validate_upload_extension(filename: str, mode: str) -> str:
    ext = Path(filename or "").suffix.lower()
    if mode == "audio" and ext not in ALLOWED_AUDIO_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported audio format '{ext}'. Allowed: {sorted(ALLOWED_AUDIO_EXTENSIONS)}",
        )
    if mode in {"video", "multimodal"} and ext not in ALLOWED_VIDEO_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported video format '{ext}'. Allowed: {sorted(ALLOWED_VIDEO_EXTENSIONS)}",
        )
    return ext


async def save_uploaded_file(upload: UploadFile, mode: str) -> tuple[str, int]:
    """Stream uploaded file to local storage while enforcing MAX_UPLOAD_MB."""
    ext = validate_upload_extension(upload.filename or "", mode)
    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024
    target_dir = settings.storage_path / "uploads"
    target_dir.mkdir(parents=True, exist_ok=True)
    target_path = target_dir / f"{uuid.uuid4()}{ext}"

    size = 0
    chunk_size = 1024 * 1024
    try:
        with target_path.open("wb") as buffer:
            while chunk := await upload.read(chunk_size):
                size += len(chunk)
                if size > max_bytes:
                    raise HTTPException(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        detail=f"File exceeds {settings.MAX_UPLOAD_MB} MB limit",
                    )
                buffer.write(chunk)
    except Exception:
        if target_path.exists():
            target_path.unlink(missing_ok=True)
        raise

    return str(target_path), size


def delete_stored_file(file_path: str) -> bool:
    path = Path(file_path)
    if path.exists() and path.is_file():
        path.unlink(missing_ok=True)
        return True
    return False


def get_storage_stats(db: Session) -> dict[str, int]:
    uploads_dir = settings.storage_path / "uploads"
    total_files = 0
    total_bytes = 0
    if uploads_dir.exists():
        for item in uploads_dir.rglob("*"):
            if item.is_file():
                total_files += 1
                total_bytes += item.stat().st_size

    retention_setting = db.get(SystemSetting, "retention_days")
    retention_days = int(retention_setting.value) if retention_setting else settings.DEFAULT_RETENTION_DAYS

    active_media_jobs = len(
        db.scalars(select(AnalysisJob.id).where(AnalysisJob.file_deleted_at.is_(None))).all()
    )
    return {
        "total_files": total_files,
        "total_bytes": total_bytes,
        "retention_days": retention_days,
        "active_media_jobs": active_media_jobs,
    }


def purge_expired_media(db: Session) -> int:
    """Delete uploaded media older than retention_days while preserving analysis records."""
    retention_setting = db.get(SystemSetting, "retention_days")
    retention_days = int(retention_setting.value) if retention_setting else settings.DEFAULT_RETENTION_DAYS
    cutoff = datetime.now(timezone.utc) - timedelta(days=retention_days)

    expired_jobs = db.scalars(
        select(AnalysisJob).where(
            AnalysisJob.file_deleted_at.is_(None),
            AnalysisJob.created_at < cutoff,
        )
    ).all()

    purged = 0
    now = datetime.now(timezone.utc)
    for job in expired_jobs:
        delete_stored_file(job.file_path)
        job.file_deleted_at = now
        purged += 1

    if purged:
        db.commit()
    return purged


def clear_temp_artifacts(job_id: str) -> None:
    temp_dir = settings.storage_path / "temp" / job_id
    if temp_dir.exists():
        shutil.rmtree(temp_dir, ignore_errors=True)
