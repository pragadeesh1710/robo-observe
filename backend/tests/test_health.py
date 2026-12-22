"""Automated tests for GET /api/v1/health and configuration behavior."""

import asyncio

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.main import create_app

EXPECTED_KEYS = {
    "status",
    "app_env",
    "db_dialect",
    "llm_provider",
    "llm_ready",
    "max_upload_mb",
    "storage_mode",
}


@pytest.fixture(autouse=True)
def clear_settings_cache() -> None:
    """Ensure cached settings never leak between test cases."""
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_health_default_without_gemini_key(monkeypatch: pytest.MonkeyPatch) -> None:
    """Missing GEMINI_API_KEY must not crash and must report llm_ready=False."""
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    app = create_app(Settings(_env_file=None))
    client = TestClient(app)

    response = client.get("/api/v1/health")

    assert response.status_code == 200
    payload = response.json()
    assert set(payload.keys()) == EXPECTED_KEYS
    assert payload == {
        "status": "ok",
        "app_env": "local",
        "db_dialect": "sqlite",
        "llm_provider": "gemini",
        "llm_ready": False,
        "max_upload_mb": 150,
        "storage_mode": "local",
    }
    assert isinstance(payload["llm_ready"], bool)
    assert isinstance(payload["max_upload_mb"], int)


def test_health_whitespace_gemini_key_not_ready() -> None:
    """Whitespace-only GEMINI_API_KEY must evaluate llm_ready=False."""
    settings = Settings(_env_file=None, GEMINI_API_KEY="   ")
    app = create_app(settings)
    client = TestClient(app)

    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json()["llm_ready"] is False


def test_health_reflects_configured_values_and_never_leaks_secret() -> None:
    """Non-empty configuration overrides are reflected without exposing the key."""
    secret_value = "test-placeholder-credential-value"
    settings = Settings(
        _env_file=None,
        APP_ENV="staging",
        DB_DIALECT="postgresql",
        LLM_PROVIDER="gemini",
        GEMINI_API_KEY=secret_value,
        MAX_UPLOAD_MB=250,
        STORAGE_MODE="s3",
    )
    app = create_app(settings)
    client = TestClient(app)

    response = client.get("/api/v1/health")

    assert response.status_code == 200
    payload = response.json()
    assert set(payload.keys()) == EXPECTED_KEYS
    assert payload == {
        "status": "ok",
        "app_env": "staging",
        "db_dialect": "postgresql",
        "llm_provider": "gemini",
        "llm_ready": True,
        "max_upload_mb": 250,
        "storage_mode": "s3",
    }
    assert secret_value not in response.text


def test_cors_allows_configured_origin() -> None:
    """Configured frontend origins receive Access-Control-Allow-Origin."""
    settings = Settings(
        _env_file=None,
        CORS_ORIGINS="http://localhost:5173,http://127.0.0.1:5173",
    )
    app = create_app(settings)
    client = TestClient(app)

    response = client.get(
        "/api/v1/health",
        headers={"Origin": "http://localhost:5173"},
    )

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "http://localhost:5173"


def test_cors_rejects_unconfigured_origin() -> None:
    """Origins not in CORS_ORIGINS do not receive allow-origin header."""
    settings = Settings(
        _env_file=None,
        CORS_ORIGINS="http://localhost:5173,http://127.0.0.1:5173",
    )
    app = create_app(settings)
    client = TestClient(app)

    response = client.get(
        "/api/v1/health",
        headers={"Origin": "https://untrusted.example"},
    )

    assert response.status_code == 200
    assert "access-control-allow-origin" not in response.headers


def test_health_via_httpx_async_client() -> None:
    """Verify the endpoint through an HTTPX AsyncClient transport."""

    async def _run() -> httpx.Response:
        app = create_app(Settings(_env_file=None, GEMINI_API_KEY=""))
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(
            transport=transport,
            base_url="http://test",
        ) as client:
            return await client.get("/api/v1/health")

    response = asyncio.run(_run())

    assert response.status_code == 200
    data = response.json()
    assert set(data.keys()) == EXPECTED_KEYS
    assert data["status"] == "ok"
    assert data["llm_ready"] is False


def test_unknown_endpoint_returns_404() -> None:
    """Future-week endpoints are not implemented in Week 1."""
    app = create_app(Settings(_env_file=None))
    client = TestClient(app)

    assert client.get("/api/v1/nonexistent").status_code == 404
