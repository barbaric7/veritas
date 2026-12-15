from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import hash_password
from app.models.entities import ModelConfig, SystemSetting, User


def seed_initial_data(db: Session) -> None:
    """Create default admin, standard user, model configs, and settings if absent."""
    if not db.scalar(select(User).where(User.email == settings.SEED_ADMIN_EMAIL)):
        db.add(
            User(
                email=settings.SEED_ADMIN_EMAIL,
                full_name="System Administrator",
                hashed_password=hash_password(settings.SEED_ADMIN_PASSWORD),
                role="admin",
                is_active=True,
            )
        )

    if not db.scalar(select(User).where(User.email == settings.SEED_USER_EMAIL)):
        db.add(
            User(
                email=settings.SEED_USER_EMAIL,
                full_name="Demo Analyst",
                hashed_password=hash_password(settings.SEED_USER_PASSWORD),
                role="user",
                is_active=True,
            )
        )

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
                "status": "baseline_unverified",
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
                "status": "baseline_unverified",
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
                "status": "baseline_unverified",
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
