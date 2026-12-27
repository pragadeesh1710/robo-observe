"""Bounded background job worker pool using ThreadPoolExecutor for Week 3 stubs."""

import hashlib
import logging
from concurrent.futures import ThreadPoolExecutor
from typing import Optional

from sqlalchemy.orm import Session, sessionmaker

from app.config import get_settings
from app.db.models import IngestionJob, UploadedFile
from app.db.session import SessionLocal

logger = logging.getLogger("robo_observe.worker")

settings = get_settings()
executor = ThreadPoolExecutor(max_workers=settings.worker_count)


def compute_file_sha256(file_path: str) -> str:
    """Compute SHA-256 hash of a file efficiently in chunks."""
    sha256_hash = hashlib.sha256()
    with open(file_path, "rb") as f:
        for byte_block in iter(lambda: f.read(65536), b""):
            sha256_hash.update(byte_block)
    return sha256_hash.hexdigest()


def run_ingestion_job_stub(
    job_id: int,
    file_id: str,
    file_path: str,
    filename: str,
    session_factory: Optional[sessionmaker[Session]] = None,
) -> None:
    """Background worker stub for Week 3.

    Transitions job from queued -> running -> failed with 'Parser not yet implemented for format <ext>'.
    NEVER marks an unparsed file as completed.
    """
    ext = filename[filename.rfind("."):] if "." in filename else "unknown"
    error_msg = f"Parser not yet implemented for format '{ext}'"

    factory = session_factory if session_factory is not None else SessionLocal
    db: Session = factory()
    try:
        job = db.get(IngestionJob, job_id)
        if not job:
            return

        job.status = "running"
        job.stage = "parsing"
        job.progress_pct = 10.0
        db.commit()

        # Simulate brief async work
        job.status = "failed"
        job.stage = "failed"
        job.progress_pct = 0.0
        job.error_message = error_msg
        db.commit()
    except Exception as e:
        db.rollback()
        job = db.get(IngestionJob, job_id)
        if job:
            job.status = "failed"
            job.stage = "failed"
            job.progress_pct = 0.0
            job.error_message = str(e)
            db.commit()
    finally:
        db.close()


def submit_ingestion_job(
    job_id: int,
    file_id: str,
    file_path: str,
    filename: str,
    session_factory: Optional[sessionmaker[Session]] = None,
) -> None:
    """Submit background ingestion job to the bounded ThreadPoolExecutor."""
    executor.submit(
        run_ingestion_job_stub,
        job_id,
        file_id,
        file_path,
        filename,
        session_factory,
    )
