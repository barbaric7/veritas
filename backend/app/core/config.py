from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "Veritas Deepfake Detection"
    SECRET_KEY: str = "change-this-dev-secret-key-in-production"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 720
    DATABASE_URL: str = "sqlite:///./veritas.db"
    STORAGE_DIR: str = "./storage"
    MAX_UPLOAD_MB: int = 100
    DEFAULT_RETENTION_DAYS: int = 30

    # Inference routing: auto | hf_api | local_gpu | heuristic
    INFERENCE_MODE: str = "auto"
    HF_API_TOKEN: str = ""

    # Default dev seed credentials
    SEED_ADMIN_EMAIL: str = "admin@veritas.com"
    SEED_ADMIN_PASSWORD: str = "Admin@12345"
    SEED_USER_EMAIL: str = "user@veritas.com"
    SEED_USER_PASSWORD: str = "User@12345"

    CORS_ORIGINS: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    @property
    def storage_path(self) -> Path:
        path = Path(self.STORAGE_DIR)
        path.mkdir(parents=True, exist_ok=True)
        return path


settings = Settings()
