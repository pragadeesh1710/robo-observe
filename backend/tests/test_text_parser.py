"""Automated tests for Week 4 BaseLogParser and streaming TextLogParser."""

import io
import json
import pathlib
import time
from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.config import Settings
from app.db.models import IngestionJob, LogRecord, UploadedFile
from app.main import create_app
from app.parsers.text_parser import TextLogParser


@pytest.fixture
def test_app_client(tmp_path: pathlib.Path) -> Generator[tuple[TestClient, pathlib.Path, Session], None, None]:
    """Provide a TestClient configured with an isolated temp database and upload directory."""
    db_file = tmp_path / "test_parser.db"
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)

    db_url = f"sqlite:///{db_file}"
    settings = Settings(
        _env_file=None,
        DATABASE_URL=db_url,
        UPLOAD_DIR=str(upload_dir),
        MAX_UPLOAD_MB=10,
    )
    app = create_app(settings)

    with TestClient(app) as client:
        # Open session directly from app engine
        from sqlalchemy.orm import sessionmaker
        engine = app.state.db_engine
        session_factory = sessionmaker(bind=engine, autocommit=False, autoflush=False)
        with session_factory() as session:
            yield client, upload_dir, session


def test_ros2_spdlog_line_parsing() -> None:
    """Test line parser on standard ROS 2 rcl_logging_spdlog format."""
    parser = TextLogParser()
    line = "[INFO] [1700000000.123456789] [nav_controller]: robot_navigation_timeout_test started\n"
    norm = parser.parse_line(line, line_no=1)

    assert norm is not None
    assert norm.level == "INFO"
    assert norm.component == "nav_controller"
    assert norm.message == "robot_navigation_timeout_test started"
    assert norm.timestamp_ns == 1700000000123456789
    assert norm.clock_source == "wall_utc"
    assert norm.source_ref == "line:1"
    assert len(norm.record_hash) == 64


def test_iso8601_line_parsing() -> None:
    """Test line parser on ISO-8601 formatted timestamps."""
    parser = TextLogParser()
    line = "2026-12-21T18:00:00.123456Z [ERROR] [path_follower]: obstacle detected in path\n"
    norm = parser.parse_line(line, line_no=5)

    assert norm is not None
    assert norm.level == "ERROR"
    assert norm.component == "path_follower"
    assert norm.message == "obstacle detected in path"
    assert norm.clock_source == "wall_utc"
    assert norm.source_ref == "line:5"


def test_missing_timestamp_defaults_to_missing_clock_source() -> None:
    """Test lines without timestamps default clock_source to 'missing'."""
    parser = TextLogParser()
    line = "[WARN] [battery_monitor]: low battery threshold reached\n"
    norm = parser.parse_line(line, line_no=12)

    assert norm is not None
    assert norm.level == "WARN"
    assert norm.component == "battery_monitor"
    assert norm.message == "low battery threshold reached"
    assert norm.clock_source == "missing"
    assert norm.source_ref == "line:12"


def test_batching_yields_1000_row_chunks(tmp_path: pathlib.Path) -> None:
    """Test streaming parser yields records in exact batches of up to 1,000."""
    log_file = tmp_path / "large_run.log"
    total_lines = 2500
    with open(log_file, "w", encoding="utf-8") as f:
        for i in range(total_lines):
            f.write(f"[INFO] [1700000000.{i:09d}] [sensor_node]: observation {i}\n")

    parser = TextLogParser(batch_size=1000)
    batch_sizes = [len(batch) for batch in parser.parse(str(log_file), file_id="file-1")]

    assert batch_sizes == [1000, 1000, 500]
    assert parser.processed_records == 2500
    assert parser.parse_error_count == 0


def test_partial_corruption_sets_job_and_file_status_partial(
    test_app_client: tuple[TestClient, pathlib.Path, Session]
) -> None:
    """Test partially corrupted file (valid lines + malformed lines) transitions to 'partial'."""
    client, _, session = test_app_client

    content = (
        "[INFO] [1700000000.100000000] [core]: valid initialization line 1\n"
        "GARBAGE MALFORMED LINE THAT FAILS TO PARSE\n"
        "[INFO] [1700000001.200000000] [core]: valid initialization line 2\n"
        "ANOTHER UNRECOGNIZED LINE OF CORRUPTION\n"
        "[ERROR] [1700000002.300000000] [core]: valid error line 3\n"
    ).encode("utf-8")

    response = client.post(
        "/api/v1/files/upload",
        files={"file": ("corrupted.log", io.BytesIO(content), "text/plain")},
        data={"data_origin": "synthetic"},
    )
    assert response.status_code == 202
    job_id = response.json()["job_id"]
    file_id = response.json()["file_id"]

    # Poll until job completes
    max_retries = 30
    job_data = {}
    for _ in range(max_retries):
        res = client.get(f"/api/v1/jobs/{job_id}")
        job_data = res.json()
        if job_data["status"] in {"completed", "partial", "failed"}:
            break
        time.sleep(0.1)

    assert job_data["status"] == "partial"
    assert job_data["progress_pct"] == 100.0

    # Verify DB records
    numeric_fid = int(file_id)
    file_row = session.get(UploadedFile, numeric_fid)
    assert file_row is not None
    assert file_row.status == "partial"
    assert file_row.total_records == 3

    job_row = session.get(IngestionJob, job_id)
    assert job_row is not None
    assert job_row.parse_error_count == 2
    assert job_row.parse_errors_json is not None
    parsed_errors = json.loads(job_row.parse_errors_json)
    assert len(parsed_errors) == 2
    assert parsed_errors[0]["line_no"] == 2


def test_upload_syn_01_populates_log_records_and_fts5(
    test_app_client: tuple[TestClient, pathlib.Path, Session]
) -> None:
    """Test uploading SYN-01.log populates log_records and triggers FTS5 indexing."""
    client, _, session = test_app_client

    syn_01_content = (
        "[INFO] [1700000000.123456789] [nav_controller]: robot_navigation_timeout_test started\n"
        "[INFO] [1700000005.234567890] [nav_controller]: Navigating toward waypoint Alpha\n"
        "[WARN] [path_follower]: Slow progress detected, retrying path plan\n"
        "[ERROR] [1700000010.500000000] [nav_controller]: Navigation timeout waiting for goal response in path follower\n"
        "[FATAL] [safety_monitor]: Navigation goal timeout triggered emergency stop\n"
    ).encode("utf-8")

    response = client.post(
        "/api/v1/files/upload",
        files={"file": ("SYN-01.log", io.BytesIO(syn_01_content), "text/plain")},
        data={"data_origin": "synthetic"},
    )
    assert response.status_code == 202
    job_id = response.json()["job_id"]
    file_id = response.json()["file_id"]

    # Poll until job completes
    max_retries = 30
    job_data = {}
    for _ in range(max_retries):
        res = client.get(f"/api/v1/jobs/{job_id}")
        job_data = res.json()
        if job_data["status"] == "completed":
            break
        time.sleep(0.1)

    assert job_data["status"] == "completed"

    numeric_fid = int(file_id)
    file_row = session.get(UploadedFile, numeric_fid)
    assert file_row is not None
    assert file_row.status == "ready"
    assert file_row.total_records == 5

    # Query log_records table
    records = session.scalars(
        select(LogRecord).where(LogRecord.file_id == numeric_fid).order_by(LogRecord.id)
    ).all()
    assert len(records) == 5
    assert records[0].component == "nav_controller"
    assert records[3].level == "ERROR"
    assert records[4].level == "FATAL"

    # Verify FTS5 Full-Text Search indexing
    engine = session.get_bind()
    with engine.connect() as conn:
        fts_hits = conn.execute(
            text("SELECT rowid, message, component FROM log_records_fts WHERE log_records_fts MATCH :query;"),
            {"query": "timeout"},
        ).fetchall()
        assert len(fts_hits) >= 2
