"""Bounded background job worker pool using ThreadPoolExecutor for log ingestion."""

import hashlib
import json
import logging
import os
from concurrent.futures import ThreadPoolExecutor
from typing import Optional

from sqlalchemy.orm import Session, sessionmaker

from app.config import get_settings
from app.db.models import IngestionJob, LogRecord, UploadedFile
from app.db.session import SessionLocal
from app.parsers.text_parser import TextLogParser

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


def process_text_log_file(
    job_id: int,
    file_id: int | str,
    file_path: str,
    filename: str,
    session_factory: Optional[sessionmaker[Session]] = None,
    robot_id_override: Optional[str] = None,
) -> None:
    """Stream .log / .txt line-by-line via TextLogParser and batch-insert every 1,000 rows."""
    factory = session_factory if session_factory is not None else SessionLocal
    db: Session = factory()
    try:
        job = db.get(IngestionJob, job_id)
        numeric_file_id = int(file_id) if str(file_id).isdigit() else (job.file_id if job else None)
        file_record = db.get(UploadedFile, numeric_file_id) if numeric_file_id else None

        if not job:
            return

        job.status = "running"
        job.stage = "parsing"
        job.progress_pct = 5.0
        db.commit()

        file_size = os.path.getsize(file_path) if os.path.exists(file_path) else 0
        parser = TextLogParser(batch_size=1000)
        total_inserted = 0

        for batch in parser.parse(file_path, file_id, robot_id_override=robot_id_override):
            db_records = [
                LogRecord(
                    file_id=job.file_id,
                    timestamp=norm.timestamp,
                    level=norm.level,
                    component=norm.component,
                    message=norm.message,
                    record_hash=norm.record_hash,
                    timestamp_ns=norm.timestamp_ns,
                    raw_timestamp=norm.raw_timestamp,
                    clock_source=norm.clock_source,
                    robot_id=norm.robot_id,
                    source_ref=norm.source_ref,
                )
                for norm in batch
            ]
            db.add_all(db_records)
            db.commit()

            total_inserted += len(batch)
            job.processed_records = total_inserted
            if file_size > 0:
                pct = 5.0 + 90.0 * min(1.0, parser.bytes_read / file_size)
                job.progress_pct = round(pct, 1)
            db.commit()

        job.processed_records = total_inserted
        job.parse_error_count = parser.parse_error_count
        if parser.parse_errors:
            job.parse_errors_json = json.dumps(parser.parse_errors)

        if file_record:
            file_record.total_records = total_inserted

        if total_inserted > 0 and parser.parse_error_count > 0:
            job.status = "partial"
            job.stage = "completed"
            job.progress_pct = 100.0
            if file_record:
                file_record.status = "partial"
        elif total_inserted > 0:
            job.status = "completed"
            job.stage = "completed"
            job.progress_pct = 100.0
            if file_record:
                file_record.status = "ready"
        else:
            job.status = "failed"
            job.stage = "failed"
            job.progress_pct = 0.0
            job.error_message = (
                f"No valid log records found in file ({parser.parse_error_count} malformed lines)"
            )
            if file_record:
                file_record.status = "failed"

        db.commit()
    except Exception as e:
        db.rollback()
        logger.exception("Error processing text log %s: %s", filename, e)
        job = db.get(IngestionJob, job_id)
        if job:
            job.status = "failed"
            job.stage = "failed"
            job.progress_pct = 0.0
            job.error_message = str(e)
            db.commit()
    finally:
        db.close()


def run_ingestion_job(
    job_id: int,
    file_id: str,
    file_path: str,
    filename: str,
    session_factory: Optional[sessionmaker[Session]] = None,
    robot_id_override: Optional[str] = None,
) -> None:
    """Dispatch ingestion job to appropriate parser based on file format extension."""
    ext = filename[filename.rfind(".") :].lower() if "." in filename else ""

    if ext in {".log", ".txt"}:
        process_text_log_file(
            job_id,
            file_id,
            file_path,
            filename,
            session_factory=session_factory,
            robot_id_override=robot_id_override,
        )
        return

    # Formats not yet implemented (Week 5: .jsonl, .csv; Week 7: .mcap; Week 14: .zip/.db3)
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
    robot_id_override: Optional[str] = None,
) -> None:
    """Submit background ingestion job to the bounded ThreadPoolExecutor."""
    executor.submit(
        run_ingestion_job,
        job_id,
        file_id,
        file_path,
        filename,
        session_factory,
        robot_id_override,
    )
