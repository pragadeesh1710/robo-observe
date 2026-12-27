"""Automated tests for Week 3 upload security, magic bytes, streaming size limits, and stub worker behavior."""

import io
import pathlib
import time
from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings
from app.db.init_db import init_db
from app.db.session import create_db_engine
from app.main import create_app


@pytest.fixture
def test_app_client(tmp_path: pathlib.Path) -> Generator[tuple[TestClient, pathlib.Path], None, None]:
    """Provide a TestClient configured with an isolated temp database and upload directory."""
    db_file = tmp_path / "test_upload.db"
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)

    db_url = f"sqlite:///{db_file}"
    settings = Settings(
        _env_file=None,
        DATABASE_URL=db_url,
        UPLOAD_DIR=str(upload_dir),
        MAX_UPLOAD_MB=1,  # Small limit for testing 413 error
    )
    app = create_app(settings)

    with TestClient(app) as client:
        yield client, upload_dir


def test_valid_log_upload_returns_202_and_stub_worker_failure(test_app_client: tuple[TestClient, pathlib.Path]) -> None:
    """Test valid .log upload returns 202, queues job, and worker transitions job to failed with parser not implemented."""
    client, _ = test_app_client

    log_content = b"[INFO] [1700000000.123456789] [nav]: robot_navigation_timeout_test started\n"
    response = client.post(
        "/api/v1/files/upload",
        files={"file": ("robot_run.log", io.BytesIO(log_content), "text/plain")},
        data={"data_origin": "synthetic"},
    )

    assert response.status_code == 202
    data = response.json()
    assert data["original_filename"] == "robot_run.log"
    assert data["is_duplicate"] is False
    assert "file_id" in data
    assert "job_id" in data
    assert data["status"] == "queued"

    job_id = data["job_id"]

    # Poll job status until worker completes stub execution (running -> failed)
    max_retries = 20
    job_data = {}
    for _ in range(max_retries):
        job_res = client.get(f"/api/v1/jobs/{job_id}")
        assert job_res.status_code == 200
        job_data = job_res.json()
        if job_data["status"] == "failed":
            break
        time.sleep(0.1)

    assert job_data["status"] == "failed"
    assert "Parser not yet implemented" in job_data["error_message"]


def test_oversized_upload_returns_413(test_app_client: tuple[TestClient, pathlib.Path]) -> None:
    """Test oversized file upload exceeding MAX_UPLOAD_MB returns HTTP 413."""
    client, _ = test_app_client

    # MAX_UPLOAD_MB is set to 1MB in fixture; send 2MB payload
    large_content = b"A" * (2 * 1_048_576)
    response = client.post(
        "/api/v1/files/upload",
        files={"file": ("large.log", io.BytesIO(large_content), "text/plain")},
        data={"data_origin": "real"},
    )

    assert response.status_code == 413


def test_forged_mcap_header_returns_400(test_app_client: tuple[TestClient, pathlib.Path]) -> None:
    """Test .mcap file with invalid magic bytes returns HTTP 400."""
    client, _ = test_app_client

    bad_mcap = b"INVALID_HEADER_BYTES"
    response = client.post(
        "/api/v1/files/upload",
        files={"file": ("bad.mcap", io.BytesIO(bad_mcap), "application/octet-stream")},
        data={"data_origin": "real"},
    )

    assert response.status_code == 400
    assert "Invalid MCAP magic bytes" in response.json()["detail"]


def test_list_files_endpoint(test_app_client: tuple[TestClient, pathlib.Path]) -> None:
    """Test GET /api/v1/files lists uploaded files successfully."""
    client, _ = test_app_client

    log_content = b"[INFO] test message\n"
    client.post(
        "/api/v1/files/upload",
        files={"file": ("test_list.log", io.BytesIO(log_content), "text/plain")},
        data={"data_origin": "synthetic"},
    )

    response = client.get("/api/v1/files")
    assert response.status_code == 200
    files = response.json()
    assert isinstance(files, list)
    assert len(files) >= 1
    assert files[0]["original_filename"] == "test_list.log"
