from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import require_admin
from app.models.entities import AnalysisJob, AuditLog, ModelConfig, SystemSetting, User
from app.schemas.admin import (
    AdminUserUpdate,
    AuditLogOut,
    ModelConfigOut,
    ModelConfigUpdate,
    MonitoringOverview,
    RetentionPolicyUpdate,
    StorageStatusOut,
)
from app.schemas.analysis import AnalysisJobSummary
from app.schemas.auth import UserPublic
from app.services.audit import record_audit_log
from app.services.storage import get_storage_stats, purge_expired_media

router = APIRouter(prefix="/api/admin", tags=["Admin"])


@router.get("/users", response_model=list[UserPublic])
def list_users(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    users = db.scalars(select(User).order_by(desc(User.created_at))).all()
    return [UserPublic.model_validate(u) for u in users]


@router.patch("/users/{user_id}", response_model=UserPublic)
def update_user(
    user_id: str,
    payload: AdminUserUpdate,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    if user.id == admin.id and payload.is_active is False:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot disable your own admin account")

    if payload.role is not None:
        user.role = payload.role
    if payload.is_active is not None:
        user.is_active = payload.is_active
    db.commit()
    db.refresh(user)

    record_audit_log(
        db,
        action="admin_user_updated",
        resource_type="user",
        actor_user_id=admin.id,
        resource_id=user.id,
        details=payload.model_dump(exclude_none=True),
        ip_address=request.client.host if request.client else None,
    )
    return UserPublic.model_validate(user)


@router.get("/models", response_model=list[ModelConfigOut])
def list_models(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    models = db.scalars(select(ModelConfig).order_by(ModelConfig.modality)).all()
    return [ModelConfigOut.model_validate(m) for m in models]


@router.patch("/models/{model_config_id}", response_model=ModelConfigOut)
def update_model_config(
    model_config_id: str,
    payload: ModelConfigUpdate,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    cfg = db.get(ModelConfig, model_config_id)
    if not cfg:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Model configuration not found")

    updates = payload.model_dump(exclude_none=True)
    new_low = updates.get("inconclusive_low", cfg.inconclusive_low)
    new_high = updates.get("inconclusive_high", cfg.inconclusive_high)
    if new_low >= new_high:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="inconclusive_low must be strictly less than inconclusive_high",
        )

    for key, val in updates.items():
        setattr(cfg, key, val)
    db.commit()
    db.refresh(cfg)

    record_audit_log(
        db,
        action="admin_model_updated",
        resource_type="model_config",
        actor_user_id=admin.id,
        resource_id=cfg.id,
        details=updates,
        ip_address=request.client.host if request.client else None,
    )
    return ModelConfigOut.model_validate(cfg)


@router.get("/monitoring", response_model=MonitoringOverview)
def get_monitoring_overview(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    total_jobs = db.scalar(select(func.count(AnalysisJob.id))) or 0

    mode_rows = db.execute(select(AnalysisJob.mode, func.count(AnalysisJob.id)).group_by(AnalysisJob.mode)).all()
    status_rows = db.execute(select(AnalysisJob.status, func.count(AnalysisJob.id)).group_by(AnalysisJob.status)).all()
    verdict_rows = db.execute(select(AnalysisJob.verdict, func.count(AnalysisJob.id)).group_by(AnalysisJob.verdict)).all()
    avg_time = db.scalar(
        select(func.avg(AnalysisJob.processing_time_ms)).where(AnalysisJob.processing_time_ms.is_not(None))
    )

    return MonitoringOverview(
        total_jobs=total_jobs,
        by_mode={k: v for k, v in mode_rows if k},
        by_status={k: v for k, v in status_rows if k},
        by_verdict={(k or "pending"): v for k, v in verdict_rows},
        avg_processing_time_ms=round(float(avg_time), 2) if avg_time is not None else None,
    )


@router.get("/analyses", response_model=list[AnalysisJobSummary])
def list_all_analyses(
    limit: int = 50,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    jobs = db.scalars(select(AnalysisJob).order_by(desc(AnalysisJob.created_at)).limit(min(limit, 200))).all()
    return [AnalysisJobSummary.model_validate(j) for j in jobs]


@router.get("/audit-logs", response_model=list[AuditLogOut])
def list_audit_logs(
    limit: int = 100,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    logs = db.scalars(select(AuditLog).order_by(desc(AuditLog.created_at)).limit(min(limit, 300))).all()
    return [AuditLogOut.model_validate(log) for log in logs]


@router.get("/storage", response_model=StorageStatusOut)
def storage_status(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return StorageStatusOut(**get_storage_stats(db))


@router.put("/storage/retention", response_model=StorageStatusOut)
def update_retention_policy(
    payload: RetentionPolicyUpdate,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    setting = db.get(SystemSetting, "retention_days")
    if setting:
        setting.value = str(payload.retention_days)
    else:
        db.add(SystemSetting(key="retention_days", value=str(payload.retention_days)))
    db.commit()

    record_audit_log(
        db,
        action="retention_policy_updated",
        resource_type="system_setting",
        actor_user_id=admin.id,
        resource_id="retention_days",
        details={"retention_days": payload.retention_days},
        ip_address=request.client.host if request.client else None,
    )
    return StorageStatusOut(**get_storage_stats(db))


@router.post("/storage/cleanup")
def trigger_storage_cleanup(
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    purged = purge_expired_media(db)
    record_audit_log(
        db,
        action="storage_cleanup_executed",
        resource_type="storage",
        actor_user_id=admin.id,
        details={"purged_files": purged},
        ip_address=request.client.host if request.client else None,
    )
    return {"purged_files": purged}
