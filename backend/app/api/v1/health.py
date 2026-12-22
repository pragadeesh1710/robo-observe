"""Health check endpoint router (API v1)."""

from fastapi import APIRouter, Depends

from app.config import Settings, get_settings
from app.schemas import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def get_health(settings: Settings = Depends(get_settings)) -> HealthResponse:
    """Return backend service health and non-secret runtime configuration."""
    return HealthResponse(
        status="ok",
        app_env=settings.app_env,
        db_dialect=settings.db_dialect,
        llm_provider=settings.llm_provider,
        llm_ready=settings.llm_ready,
        max_upload_mb=settings.max_upload_mb,
        storage_mode=settings.storage_mode,
    )
