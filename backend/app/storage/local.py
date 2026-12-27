"""Local file storage utilities for streaming untrusted uploads."""

import os
import shutil
import uuid
from fastapi import UploadFile

from app.config import get_settings


def get_upload_directory(upload_dir_override: str | None = None) -> str:
    """Return absolute path to upload directory, ensuring it exists."""
    target_dir = upload_dir_override or get_settings().upload_dir
    os.makedirs(target_dir, exist_ok=True)
    return os.path.abspath(target_dir)


async def save_upload_stream(
    file: UploadFile,
    max_size_bytes: int,
    upload_dir_override: str | None = None,
) -> tuple[str, str, int]:
    """Stream uploaded file in 1 MB chunks to a UUID filename, enforcing size limits.

    Never trust client filenames. Returns (stored_filename, absolute_file_path, total_size_bytes).
    """
    upload_dir = get_upload_directory(upload_dir_override)
    file_ext = os.path.splitext(file.filename or "")[1].lower()
    stored_filename = f"{uuid.uuid4()}{file_ext}"
    file_path = os.path.join(upload_dir, stored_filename)

    total_bytes = 0
    chunk_size = 1_048_576  # 1 MB chunks

    with open(file_path, "wb") as buffer:
        while True:
            chunk = await file.read(chunk_size)
            if not chunk:
                break
            total_bytes += len(chunk)
            if total_bytes > max_size_bytes:
                buffer.close()
                if os.path.exists(file_path):
                    os.unlink(file_path)
                raise ValueError(f"Uploaded file exceeds maximum allowed size of {max_size_bytes} bytes.")
            buffer.write(chunk)

    return stored_filename, file_path, total_bytes
