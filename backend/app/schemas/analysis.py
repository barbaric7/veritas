from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel


class AnalysisSegmentOut(BaseModel):
    id: str
    modality: str
    start_sec: float
    end_sec: float
    fake_score: float
    label: str
    reason: str
    artifact_path: Optional[str] = None

    model_config = {"from_attributes": True}


class AnalysisJobSummary(BaseModel):
    id: str
    user_id: str
    mode: Literal["audio", "video", "multimodal"]
    status: str
    verdict: Optional[str] = None
    confidence_score: Optional[float] = None
    fake_probability: Optional[float] = None
    original_filename: str
    file_size_bytes: int
    duration_seconds: Optional[float] = None
    processing_time_ms: Optional[int] = None
    created_at: datetime
    completed_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class AnalysisJobDetail(AnalysisJobSummary):
    audio_score: Optional[float] = None
    video_score: Optional[float] = None
    sync_score: Optional[float] = None
    mime_type: str
    summary_reasons_json: list[str]
    technical_indicators_json: dict[str, Any]
    model_versions_json: dict[str, Any]
    error_message: Optional[str] = None
    file_deleted_at: Optional[datetime] = None
    segments: list[AnalysisSegmentOut] = []
