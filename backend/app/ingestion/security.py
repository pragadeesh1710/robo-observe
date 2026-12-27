"""Security validation gate for uploaded robotics archives and logs."""

import os
import zipfile
from fastapi import HTTPException


ALLOWED_EXTENSIONS = {".log", ".txt", ".jsonl", ".csv", ".mcap", ".zip"}


def validate_file_extension(filename: str) -> str:
    """Validate allowed file extensions and return normalized extension."""
    ext = os.path.splitext(filename)[1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file extension '{ext}'. Allowed extensions: {sorted(list(ALLOWED_EXTENSIONS))}",
        )
    return ext


def validate_magic_bytes_and_format(file_path: str, ext: str) -> None:
    """Validate magic bytes and format integrity for uploaded files.

    - .mcap: must start with \\x89MCAP0
    - .zip: must be a valid zip archive starting with PK\\x03\\x04
    - .log, .txt, .jsonl, .csv: must be valid UTF-8 text (or ASCII)
    """
    if not os.path.exists(file_path):
        raise HTTPException(status_code=400, detail="Uploaded file not found on disk.")

    try:
        if ext == ".mcap":
            with open(file_path, "rb") as f:
                header = f.read(8)
            if not header.startswith(b"\x89MCAP0"):
                raise HTTPException(status_code=400, detail="Invalid MCAP magic bytes. File is malformed or forged.")

        elif ext == ".zip":
            with open(file_path, "rb") as f:
                sig = f.read(4)
            if not sig.startswith(b"PK\x03\x04"):
                raise HTTPException(status_code=400, detail="Invalid ZIP magic bytes. File is not a valid ZIP archive.")
            if not zipfile.is_zipfile(file_path):
                raise HTTPException(status_code=400, detail="Corrupted or invalid ZIP archive structure.")

        elif ext in {".log", ".txt", ".jsonl", ".csv"}:
            with open(file_path, "rb") as f:
                sample = f.read(8192)
            try:
                sample.decode("utf-8")
            except UnicodeDecodeError:
                raise HTTPException(status_code=400, detail="Text log file is not valid UTF-8 encoded text.")

    except HTTPException:
        if os.path.exists(file_path):
            os.unlink(file_path)
        raise
    except Exception as e:
        if os.path.exists(file_path):
            os.unlink(file_path)
        raise HTTPException(status_code=400, detail=f"File validation failed: {str(e)}")
