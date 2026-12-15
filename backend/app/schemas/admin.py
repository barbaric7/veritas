from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field


class AdminUserUpdate(BaseModel):
    role: Optional[Literal["user", "admin"]] = None
    is_active: Optional[bool] = None


class ModelConfigOut(BaseModel):
    id: str
    name: str
    modality: str
    provider: str
    model_id: str
    version: str
    is_active: bool
    inconclusive_low: float
    inconclusive_high: float
    metrics_json: dict[str, Any]
    updated_at: datetime

    model_config = {"from_attributes": True}


class ModelConfigUpdate(BaseModel):
    provider: Optional[Literal["hf_api", "local_gpu", "heuristic"]] = None
    model_id: Optional[str] = Field(default=None, min_length=2, max_length=255)
    version: Optional[str] = Field(default=None, min_length=1, max_length=40)
    is_active: Optional[bool] = None
    inconclusive_low: Optional[float] = Field(default=None, ge=0.0, le=0.5)
    inconclusive_high: Optional[float] = Field(default=None, ge=0.5, le=1.0)


class MonitoringOverview(BaseModel):
    total_jobs: int
    by_mode: dict[str, int]
    by_status: dict[str, int]
    by_verdict: dict[str, int]
    avg_processing_time_ms: Optional[float] = None


class StorageStatusOut(BaseModel):
    total_files: int
    total_bytes: int
    retention_days: int
    active_media_jobs: int


class RetentionPolicyUpdate(BaseModel):
    retention_days: int = Field(ge=1, le=3650)


class AuditLogOut(BaseModel):
    id: str
    actor_user_id: Optional[str] = None
    action: str
    resource_type: str
    resource_id: Optional[str] = None
    details_json: dict[str, Any]
    ip_address: Optional[str] = None
    created_at: datetime

    model_config = {"from_attributes": True}
