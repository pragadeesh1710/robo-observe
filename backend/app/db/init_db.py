"""Idempotent database initialisation, table creation, and FTS5 trigger setup."""

import os
from sqlalchemy import text
from sqlalchemy.engine import Engine

from app.config import get_settings
from app.db.models import Base
from app.db.session import engine as default_engine


def ensure_parent_directory(database_url: str) -> None:
    """Ensure parent data directory exists for file-based SQLite database."""
    if database_url.startswith("sqlite:///") and not database_url.startswith("sqlite:///:memory:"):
        db_file = database_url.replace("sqlite:///", "")
        parent_dir = os.path.dirname(os.path.abspath(db_file))
        if parent_dir:
            os.makedirs(parent_dir, exist_ok=True)


def init_db(target_engine: Engine | None = None) -> None:
    """Idempotently initialise SQLite WAL mode, relational tables, and FTS5 search index."""
    current_engine = target_engine if target_engine is not None else default_engine
    db_url = str(current_engine.url)

    # 1. Ensure parent storage directory exists
    ensure_parent_directory(db_url)

    # 2. Configure pragmas on connection
    with current_engine.begin() as connection:
        if current_engine.url.drivername.startswith("sqlite"):
            connection.execute(text("PRAGMA journal_mode=WAL;"))
            connection.execute(text("PRAGMA foreign_keys=ON;"))

    # 3. Create all 8 relational tables idempotently without data loss
    Base.metadata.create_all(bind=current_engine)

    # 4. Create FTS5 virtual table and external-content sync triggers
    with current_engine.begin() as connection:
        if current_engine.url.drivername.startswith("sqlite"):
            connection.execute(
                text(
                    """
                    CREATE VIRTUAL TABLE IF NOT EXISTS log_records_fts USING fts5(
                        message,
                        component,
                        content='log_records',
                        content_rowid='id'
                    );
                    """
                )
            )
            connection.execute(
                text(
                    """
                    CREATE TRIGGER IF NOT EXISTS log_records_ai AFTER INSERT ON log_records BEGIN
                        INSERT INTO log_records_fts(rowid, message, component) VALUES (new.id, new.message, new.component);
                    END;
                    """
                )
            )
            connection.execute(
                text(
                    """
                    CREATE TRIGGER IF NOT EXISTS log_records_ad AFTER DELETE ON log_records BEGIN
                        INSERT INTO log_records_fts(log_records_fts, rowid, message, component) VALUES('delete', old.id, old.message, old.component);
                    END;
                    """
                )
            )
