"""Pydantic response schemas for the Robo-Observe API."""

from pydantic import BaseModel, ConfigDict


class HealthResponse(BaseModel):
    """Exact seven-field response contract for GET /api/v1/health."""

    model_config = ConfigDict(extra="forbid")

    status: str
    app_env: str
    db_dialect: str
    llm_provider: str
    llm_ready: bool
    max_upload_mb: int
    storage_mode: str
