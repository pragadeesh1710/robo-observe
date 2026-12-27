"""FastAPI router for file uploads, background job tracking, and file listing."""

from typing import List, Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.config import get_settings, Settings
from app.db.session import get_db
from app.db.models import UploadedFile, IngestionJob
from app.storage.local import save_upload_stream
from app.ingestion.security import validate_file_extension, validate_magic_bytes_and_format
from app.ingestion.worker import compute_file_sha256, submit_ingestion_job

router = APIRouter(tags=["ingestion"])


class UploadResponse(BaseModel):
    file_id: str
    filename: str
    original_filename: str
    file_size_bytes: int
    is_duplicate: bool
    job_id: int
    status: str


class JobStatusResponse(BaseModel):
    job_id: int
    file_id: str
    status: str
    stage: str
    progress_pct: float
    total_topics: int
    total_messages: int
    processed_records: int = 0
    parse_error_count: int = 0
    error_message: Optional[str] = None


class FileListItem(BaseModel):
    id: str
    filename: str
    original_filename: str
    file_size_bytes: int
    mime_type: Optional[str] = None
    storage_mode: str
    data_origin: str = "real"
    status: str
    total_records: int
    uploaded_at: str


@router.post("/files/upload", status_code=202, response_model=UploadResponse)
async def upload_file(
    file: UploadFile = File(...),
    data_origin: str = Form("real"),
    robot_id_override: Optional[str] = Form(None),
    settings: Settings = Depends(get_settings),
    db: Session = Depends(get_db),
) -> UploadResponse:
    """Stream untrusted robotics log file, validate security, check duplicates, and queue worker."""
    if data_origin not in {"real", "synthetic"}:
        raise HTTPException(status_code=400, detail="Invalid data_origin. Must be 'real' or 'synthetic'.")

    original_name = file.filename or "unknown.log"
    ext = validate_file_extension(original_name)

    max_bytes = settings.max_upload_mb * 1_048_576

    try:
        stored_filename, file_path, size_bytes = await save_upload_stream(
            file,
            max_bytes,
            upload_dir_override=settings.upload_dir,
        )
    except ValueError as e:
        raise HTTPException(status_code=413, detail=str(e))

    # Validate magic bytes / format integrity
    validate_magic_bytes_and_format(file_path, ext)

    # Compute SHA-256
    file_hash = compute_file_sha256(file_path)

    # Check duplicate
    existing_file = db.scalar(select(UploadedFile).where(UploadedFile.file_hash == file_hash))
    is_duplicate = existing_file is not None

    db_file = UploadedFile(
        filename=stored_filename,
        original_filename=original_name,
        file_path=file_path,
        file_size_bytes=size_bytes,
        file_hash=file_hash,
        mime_type=file.content_type,
        storage_mode=settings.storage_mode,
        data_origin=data_origin,
        status="uploaded",
    )
    db.add(db_file)
    db.commit()
    db.refresh(db_file)

    # Create ingestion job
    db_job = IngestionJob(
        file_id=db_file.id,
        status="queued",
        stage="queued",
        progress_pct=0.0,
    )
    db.add(db_job)
    db.commit()
    db.refresh(db_job)

    # Submit to worker pool using the active database engine
    bind_engine = db.get_bind()
    worker_session_factory = sessionmaker(
        bind=bind_engine,
        autocommit=False,
        autoflush=False,
        class_=Session,
        expire_on_commit=False,
    )
    submit_ingestion_job(
        db_job.id,
        str(db_file.id),
        file_path,
        original_name,
        session_factory=worker_session_factory,
        robot_id_override=robot_id_override.strip() if robot_id_override and robot_id_override.strip() else None,
    )

    return UploadResponse(
        file_id=str(db_file.id),
        filename=db_file.filename,
        original_filename=db_file.original_filename,
        file_size_bytes=db_file.file_size_bytes,
        is_duplicate=is_duplicate,
        job_id=db_job.id,
        status=db_job.status,
    )


@router.get("/jobs/{job_id}", response_model=JobStatusResponse)
def get_job_status(job_id: int, db: Session = Depends(get_db)) -> JobStatusResponse:
    """Return background ingestion job status and progress."""
    job = db.get(IngestionJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Ingestion job not found.")

    return JobStatusResponse(
        job_id=job.id,
        file_id=str(job.file_id),
        status=job.status,
        stage=job.stage,
        progress_pct=job.progress_pct,
        total_topics=job.total_topics,
        total_messages=job.total_messages,
        processed_records=job.processed_records,
        parse_error_count=job.parse_error_count,
        error_message=job.error_message,
    )


@router.get("/files", response_model=List[FileListItem])
def list_files(db: Session = Depends(get_db)) -> List[FileListItem]:
    """Return list of all uploaded robotics files."""
    files = db.scalars(select(UploadedFile).order_by(UploadedFile.uploaded_at.desc())).all()
    return [
        FileListItem(
            id=str(f.id),
            filename=f.filename,
            original_filename=f.original_filename,
            file_size_bytes=f.file_size_bytes,
            mime_type=f.mime_type,
            storage_mode=f.storage_mode,
            data_origin=f.data_origin,
            status=f.status,
            total_records=f.total_records,
            uploaded_at=f.uploaded_at.isoformat(),
        )
        for f in files
    ]
