"""Automated tests for Week 2 database architecture, WAL mode, cascades, and FTS5 search."""

import pathlib
from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import inspect, select, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings
from app.db.init_db import init_db
from app.db.models import Base, ChatSession, LogRecord, UploadedFile
from app.db.session import create_db_engine
from app.main import create_app

EXPECTED_TABLES = {
    "uploaded_files",
    "ingestion_jobs",
    "recorded_topics",
    "log_records",
    "telemetry_points",
    "diagnostic_summaries",
    "chat_sessions",
    "chat_messages",
}

EXPECTED_HEALTH_KEYS = {
    "status",
    "app_env",
    "db_dialect",
    "llm_provider",
    "llm_ready",
    "max_upload_mb",
    "storage_mode",
}


@pytest.fixture
def temp_db(tmp_path: pathlib.Path) -> Generator[tuple[Engine, sessionmaker[Session], str], None, None]:
    """Provide an isolated, temporary SQLite database file for testing."""
    db_file = tmp_path / "test_robot_observability.db"
    db_url = f"sqlite:///{db_file}"
    engine = create_db_engine(db_url)
    session_factory = sessionmaker(autocommit=False, autoflush=False, bind=engine, class_=Session)

    yield engine, session_factory, db_url

    engine.dispose()


def test_1_all_eight_relational_tables_created(temp_db: tuple[Engine, sessionmaker[Session], str]) -> None:
    """1) Verify that all eight relational tables defined in docs/ARCHITECTURE.md are created."""
    engine, _, _ = temp_db
    init_db(engine)

    inspector = inspect(engine)
    created_tables = set(inspector.get_table_names())

    assert EXPECTED_TABLES.issubset(created_tables), (
        f"Missing expected relational tables: {EXPECTED_TABLES - created_tables}"
    )


def test_2_initialisation_succeeds_idempotently_and_wal_mode(
    temp_db: tuple[Engine, sessionmaker[Session], str]
) -> None:
    """2) Initialisation succeeds idempotently without data loss and PRAGMA journal_mode returns 'wal'."""
    engine, session_factory, _ = temp_db
    init_db(engine)

    # Insert test record to verify idempotent re-runs do not destroy data
    with session_factory() as session:
        session.add(ChatSession(title="Idempotency Test Session"))
        session.commit()

    # Re-run init_db a second time
    init_db(engine)

    with session_factory() as session:
        sessions = session.scalars(select(ChatSession)).all()
        assert len(sessions) == 1
        assert sessions[0].title == "Idempotency Test Session"

    # Verify WAL journal mode
    with engine.connect() as conn:
        mode = conn.execute(text("PRAGMA journal_mode;")).scalar()
        assert str(mode).lower() == "wal"


def test_3_pragma_foreign_keys_enabled(temp_db: tuple[Engine, sessionmaker[Session], str]) -> None:
    """3) PRAGMA foreign_keys returns 1 on SQLite connections."""
    engine, _, _ = temp_db
    init_db(engine)

    with engine.connect() as conn:
        foreign_keys = conn.execute(text("PRAGMA foreign_keys;")).scalar()
        assert foreign_keys == 1


def test_4_on_delete_cascade_removes_log_records(temp_db: tuple[Engine, sessionmaker[Session], str]) -> None:
    """4) ON DELETE CASCADE deletes associated log_records when a parent uploaded_files row is deleted."""
    engine, session_factory, _ = temp_db
    init_db(engine)

    with session_factory() as session:
        parent_file = UploadedFile(
            filename="robot_run_01.mcap",
            original_filename="robot_run_01.mcap",
            file_path="/data/uploads/robot_run_01.mcap",
            file_size_bytes=1024,
            mime_type="application/octet-stream",
        )
        session.add(parent_file)
        session.commit()
        session.refresh(parent_file)
        file_id = parent_file.id

        child_log = LogRecord(
            file_id=file_id,
            level="ERROR",
            component="navigation_module",
            message="robot_navigation_timeout_test failure in path follower",
            record_hash="hash_cascade_test_01",
        )
        session.add(child_log)
        session.commit()
        session.refresh(child_log)
        log_id = child_log.id

    # Verify both records exist
    with session_factory() as session:
        assert session.get(UploadedFile, file_id) is not None
        assert session.get(LogRecord, log_id) is not None

    # Delete parent uploaded_files row directly
    with session_factory() as session:
        target_file = session.get(UploadedFile, file_id)
        assert target_file is not None
        session.delete(target_file)
        session.commit()

    # Verify child log_record is deleted via ON DELETE CASCADE
    with session_factory() as session:
        assert session.get(UploadedFile, file_id) is None
        assert session.get(LogRecord, log_id) is None


def test_5_log_records_fts_virtual_table_supports_match(temp_db: tuple[Engine, sessionmaker[Session], str]) -> None:
    """5) log_records_fts virtual table exists and supports MATCH queries."""
    engine, _, _ = temp_db
    init_db(engine)

    with engine.connect() as conn:
        result = conn.execute(
            text("SELECT * FROM log_records_fts WHERE log_records_fts MATCH 'initial_check';")
        ).fetchall()
        assert isinstance(result, list)


def test_6_log_records_fts_indexes_message_and_component(temp_db: tuple[Engine, sessionmaker[Session], str]) -> None:
    """6) Inserting a log_records row makes both message and component searchable via MATCH."""
    engine, session_factory, _ = temp_db
    init_db(engine)

    unique_component = "nav_controller_unique_cmp_77"
    unique_message_token = "robot_navigation_timeout_test"

    with session_factory() as session:
        parent_file = UploadedFile(
            filename="robot_run_fts.mcap",
            original_filename="robot_run_fts.mcap",
            file_path="/data/uploads/robot_run_fts.mcap",
            file_size_bytes=2048,
            mime_type="application/octet-stream",
        )
        session.add(parent_file)
        session.commit()
        session.refresh(parent_file)

        log = LogRecord(
            file_id=parent_file.id,
            level="WARN",
            component=unique_component,
            message=f"Fatal exception: {unique_message_token} in trajectory planner",
            record_hash="hash_fts_test_01",
        )
        session.add(log)
        session.commit()

    with engine.connect() as conn:
        # Search by message token
        msg_hits = conn.execute(
            text("SELECT message, component FROM log_records_fts WHERE log_records_fts MATCH :token;"),
            {"token": unique_message_token},
        ).fetchall()
        assert len(msg_hits) == 1
        assert unique_message_token in msg_hits[0][0]

        # Search by component token
        cmp_hits = conn.execute(
            text("SELECT message, component FROM log_records_fts WHERE log_records_fts MATCH :token;"),
            {"token": unique_component},
        ).fetchall()
        assert len(cmp_hits) == 1
        assert cmp_hits[0][1] == unique_component


def test_7_deleting_log_record_removes_from_fts(temp_db: tuple[Engine, sessionmaker[Session], str]) -> None:
    """7) Deleting that log_records row removes its indexed content from MATCH queries."""
    engine, session_factory, _ = temp_db
    init_db(engine)

    unique_component = "odometry_tracker_cmp_88"
    unique_message_token = "robot_navigation_timeout_test"

    with session_factory() as session:
        parent_file = UploadedFile(
            filename="robot_run_delete.mcap",
            original_filename="robot_run_delete.mcap",
            file_path="/data/uploads/robot_run_delete.mcap",
            file_size_bytes=4096,
            mime_type="application/octet-stream",
        )
        session.add(parent_file)
        session.commit()
        session.refresh(parent_file)

        log = LogRecord(
            file_id=parent_file.id,
            level="ERROR",
            component=unique_component,
            message=f"Critical: {unique_message_token} detected in hardware bridge",
            record_hash="hash_fts_delete_01",
        )
        session.add(log)
        session.commit()
        session.refresh(log)
        log_id = log.id

    # Verify search returns hit before deletion
    with engine.connect() as conn:
        hits = conn.execute(
            text("SELECT * FROM log_records_fts WHERE log_records_fts MATCH :token;"),
            {"token": unique_component},
        ).fetchall()
        assert len(hits) == 1

    # Delete the log_record
    with session_factory() as session:
        target_log = session.get(LogRecord, log_id)
        assert target_log is not None
        session.delete(target_log)
        session.commit()

    # Verify FTS index removed the deleted row
    with engine.connect() as conn:
        post_delete_hits = conn.execute(
            text("SELECT * FROM log_records_fts WHERE log_records_fts MATCH :token;"),
            {"token": unique_component},
        ).fetchall()
        assert len(post_delete_hits) == 0


def test_8_existing_health_endpoint_returns_200_and_seven_fields(
    temp_db: tuple[Engine, sessionmaker[Session], str]
) -> None:
    """8) Existing GET /api/v1/health returns HTTP 200 and all seven expected fields."""
    _, _, db_url = temp_db
    settings = Settings(_env_file=None, DATABASE_URL=db_url)
    app = create_app(settings)

    with TestClient(app) as client:
        response = client.get("/api/v1/health")

    assert response.status_code == 200
    payload = response.json()
    assert set(payload.keys()) == EXPECTED_HEALTH_KEYS
    assert payload["status"] == "ok"
    assert payload["db_dialect"] == "sqlite"
    assert isinstance(payload["llm_ready"], bool)
    assert isinstance(payload["max_upload_mb"], int)
