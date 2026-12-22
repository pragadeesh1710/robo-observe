"""Environment-driven application configuration for Robo-Observe."""

from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed runtime settings loaded from environment variables or .env."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
        populate_by_name=True,
    )

    app_env: str = Field(default="local", alias="APP_ENV")
    db_dialect: str = Field(default="sqlite", alias="DB_DIALECT")
    llm_provider: str = Field(default="gemini", alias="LLM_PROVIDER")
    gemini_api_key: str | None = Field(default=None, alias="GEMINI_API_KEY")
    max_upload_mb: int = Field(default=150, gt=0, alias="MAX_UPLOAD_MB")
    storage_mode: str = Field(default="local", alias="STORAGE_MODE")
    database_url: str = Field(
        default="sqlite:///./data/robot_observability.db",
        alias="DATABASE_URL",
    )
    upload_dir: str = Field(default="data/uploads", alias="UPLOAD_DIR")
    worker_count: int = Field(default=2, gt=0, alias="WORKER_COUNT")
    cors_origins: str = Field(
        default=(
            "http://localhost:3000,"
            "http://127.0.0.1:3000,"
            "http://localhost:5173,"
            "http://127.0.0.1:5173"
        ),
        alias="CORS_ORIGINS",
    )

    @property
    def llm_ready(self) -> bool:
        """Return True only when a non-empty Gemini credential is configured."""
        return bool(self.gemini_api_key and self.gemini_api_key.strip())

    @property
    def cors_origins_list(self) -> list[str]:
        """Parse comma-separated CORS origins into a clean list."""
        return [
            origin.strip()
            for origin in self.cors_origins.split(",")
            if origin.strip()
        ]


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached runtime settings instance."""
    return Settings()
