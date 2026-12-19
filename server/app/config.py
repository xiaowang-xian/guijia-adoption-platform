from __future__ import annotations

import os
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parents[1]
BASE_DIR = Path(os.getenv("PROJECT_ROOT", SERVER_DIR.parent))


def _bool_env(name: str, default: bool) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


class Settings:
    app_name = "归家领养匹配平台 API"
    db_path = Path(os.getenv("DATABASE_PATH", BASE_DIR / "data" / "adoption_local.db"))
    static_dir = BASE_DIR / "public"
    web_dist_dir = Path(os.getenv("WEB_DIST_DIR", BASE_DIR / "web-dist"))
    max_image_bytes = int(os.getenv("MAX_IMAGE_BYTES", str(10 * 1024 * 1024)))
    max_video_bytes = int(os.getenv("MAX_VIDEO_BYTES", str(100 * 1024 * 1024)))
    allow_dev_login = _bool_env("ALLOW_DEV_LOGIN", True)
    auth_secret = os.getenv("AUTH_SECRET", "local-only-secret-change-before-cloud-deploy")
    token_ttl_seconds = int(os.getenv("TOKEN_TTL_SECONDS", str(60 * 60 * 24 * 7)))

    @property
    def upload_dir(self) -> Path:
        return Path(os.getenv("UPLOAD_DIR", self.db_path.parent / "uploads"))

    cors_origins = [
        origin.strip()
        for origin in os.getenv(
            "CORS_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173",
        ).split(",")
        if origin.strip()
    ]


settings = Settings()
