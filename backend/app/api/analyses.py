from pathlib import Path
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse, Response
from sqlalchemy import desc, select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.entities import AnalysisJob, ModelConfig, User
from app.schemas.analysis import AnalysisJobDetail, AnalysisJobSummary
from app.services.audit import record_audit_log
from app.services.pdf_report import build_analysis_pdf
from app.services.storage import delete_stored_file, save_uploaded_file
from app.workers.analysis_worker import process_analysis_job

router = APIRouter(prefix="/api/analyses", tags=["Analyses"])


@router.get("/providers/status")
def get_provider_status(
    _current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return active modality provider labels for UI status indicators."""
    configs = db.scalars(select(ModelConfig).order_by(ModelConfig.modality)).all()
    return [
        {
            "modality": c.modality,
            "provider": c.provider,
            "model_id": c.model_id,
            "is_active": c.is_active,
        }
        for c in configs
    ]


@router.post("", response_model=AnalysisJobSummary, status_code=status.HTTP_202_ACCEPTED)
async def create_analysis(
    request: Request,
    background_tasks: BackgroundTasks,
    mode: Literal["audio", "video", "multimodal"] = Form(...),
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    saved_path, file_size = await save_uploaded_file(file, mode=mode)

    job = AnalysisJob(
        user_id=current_user.id,
        mode=mode,
        status="queued",
        original_filename=file.filename or f"upload_{mode}",
        file_path=saved_path,
        file_size_bytes=file_size,
        mime_type=file.content_type or "application/octet-stream",
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    record_audit_log(
        db,
        action="analysis_submitted",
        resource_type="analysis_job",
        actor_user_id=current_user.id,
        resource_id=job.id,
        details={"mode": mode, "filename": job.original_filename, "bytes": file_size},
        ip_address=request.client.host if request.client else None,
    )

    background_tasks.add_task(process_analysis_job, job.id)
    return AnalysisJobSummary.model_validate(job)


@router.get("", response_model=list[AnalysisJobSummary])
def list_my_analyses(
    mode: str | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = select(AnalysisJob).where(AnalysisJob.user_id == current_user.id)
    if mode in {"audio", "video", "multimodal"}:
        query = query.where(AnalysisJob.mode == mode)
    jobs = db.scalars(query.order_by(desc(AnalysisJob.created_at))).all()
    return [AnalysisJobSummary.model_validate(job) for job in jobs]


@router.get("/{job_id}", response_model=AnalysisJobDetail)
def get_analysis_detail(
    job_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    job = db.scalar(
        select(AnalysisJob)
        .options(selectinload(AnalysisJob.segments))
        .where(AnalysisJob.id == job_id)
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Analysis job not found")
    if job.user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    return AnalysisJobDetail.model_validate(job)


@router.get("/{job_id}/media")
def stream_analysis_media(
    job_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Stream stored media file securely to authorized owner or admin for playback."""
    job = db.get(AnalysisJob, job_id)
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Analysis job not found")
    if job.user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    if job.file_deleted_at is not None:
        raise HTTPException(status_code=status.HTTP_410_GONE, detail="Media file purged by retention policy")

    media_path = Path(job.file_path)
    if not media_path.exists() or not media_path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Media file not found on storage")

    return FileResponse(path=str(media_path), media_type=job.mime_type, filename=job.original_filename)


@router.get("/{job_id}/report")
def download_analysis_report(
    job_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    job = db.scalar(
        select(AnalysisJob).options(selectinload(AnalysisJob.segments)).where(AnalysisJob.id == job_id)
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Analysis job not found")
    if job.user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    pdf_bytes = build_analysis_pdf(job)
    safe_name = Path(job.original_filename).stem.replace(" ", "_")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="veritas-{safe_name}.pdf"'},
    )


@router.delete("/{job_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_analysis(
    job_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    job = db.get(AnalysisJob, job_id)
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Analysis job not found")
    if job.user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")

    delete_stored_file(job.file_path)
    db.delete(job)
    db.commit()

    record_audit_log(
        db,
        action="analysis_deleted",
        resource_type="analysis_job",
        actor_user_id=current_user.id,
        resource_id=job_id,
        ip_address=request.client.host if request.client else None,
    )
