from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password
from app.models.entities import ModelConfig, SystemSetting, User


def _ensure_user(db: Session, email: str, full_name: str, password: str, role: str) -> None:
    normalized = email.strip().lower()
    existing = db.scalar(select(User).where(User.email == normalized))
    if existing:
        # Ensure default seeded accounts always stay active with their expected role
        if normalized in {
            settings.SEED_ADMIN_EMAIL.strip().lower(),
            settings.SEED_USER_EMAIL.strip().lower(),
            "admin@veritas.com",
            "user@veritas.com",
        }:
            existing.hashed_password = hash_password(password)
            existing.role = role
            existing.is_active = True
        return
    db.add(
        User(
            email=normalized,
            full_name=full_name,
            hashed_password=hash_password(password),
            role=role,
            is_active=True,
        )
    )


def seed_initial_data(db: Session) -> None:
    """Create default admin, standard user, model configs, and settings if absent."""
    _ensure_user(
        db,
        settings.SEED_ADMIN_EMAIL,
        "System Administrator",
        settings.SEED_ADMIN_PASSWORD,
        "admin",
    )
    _ensure_user(
        db,
        settings.SEED_USER_EMAIL,
        "Lead Analyst",
        settings.SEED_USER_PASSWORD,
        "user",
    )
    # Guarantee standard .com credentials exist even if an earlier DB used .local
    _ensure_user(db, "admin@veritas.com", "System Administrator", "Admin@12345", "admin")
    _ensure_user(db, "user@veritas.com", "Lead Analyst", "User@12345", "user")

    default_models = [
        ModelConfig(
            name="Wav2Vec2 Audio Deepfake Detector",
            modality="audio",
            provider="hf_api",
            model_id="MelodyMachine/Deepfake-audio-detection-V2",
            version="2.0.0",
            is_active=True,
            inconclusive_low=0.40,
            inconclusive_high=0.60,
            metrics_json={
                "status": "active",
                "accuracy": None,
                "precision": None,
                "recall": None,
                "f1_score": None,
                "fpr": None,
                "roc_auc": None,
            },
        ),
        ModelConfig(
            name="SigLIP Face Frame Deepfake Detector",
            modality="video",
            provider="hf_api",
            model_id="prithivMLmods/deepfake-detector-model-v1",
            version="1.0.0",
            is_active=True,
            inconclusive_low=0.40,
            inconclusive_high=0.60,
            metrics_json={
                "status": "active",
                "accuracy": None,
                "precision": None,
                "recall": None,
                "f1_score": None,
                "fpr": None,
                "roc_auc": None,
            },
        ),
        ModelConfig(
            name="MediaPipe + SyncNet AV Verification",
            modality="av_sync",
            provider="local_gpu",
            model_id="syncnet_v2_mediapipe",
            version="1.0.0",
            is_active=True,
            inconclusive_low=0.40,
            inconclusive_high=0.60,
            metrics_json={
                "status": "active",
                "accuracy": None,
                "precision": None,
                "recall": None,
                "f1_score": None,
                "fpr": None,
                "roc_auc": None,
            },
        ),
    ]

    existing_modalities = set(db.scalars(select(ModelConfig.modality)).all())
    for model_cfg in default_models:
        if model_cfg.modality not in existing_modalities:
            db.add(model_cfg)

    if not db.get(SystemSetting, "retention_days"):
        db.add(SystemSetting(key="retention_days", value=str(settings.DEFAULT_RETENTION_DAYS)))

    db.commit()
