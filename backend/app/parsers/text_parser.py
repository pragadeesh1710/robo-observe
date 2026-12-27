"""Streaming line-by-line parser for ROS 2 rcl_logging_spdlog and generic text logs."""

import hashlib
import json
import logging
import re
from datetime import datetime, timezone
from typing import Callable, Generator, List, Optional

from app.parsers.base import BaseLogParser, NormalizedLog

logger = logging.getLogger("robo_observe.parser.text")

# Standard robotics severity levels allowlist
SEVERITY_LEVELS = {"DEBUG", "INFO", "WARN", "ERROR", "FATAL"}
LEVEL_MAPPING = {
    "DEBUG": "DEBUG",
    "INFO": "INFO",
    "WARN": "WARN",
    "WARNING": "WARN",
    "ERROR": "ERROR",
    "FATAL": "FATAL",
    "CRITICAL": "FATAL",
}

# Regex 1: ROS 2 rcl_logging_spdlog: [LEVEL] [sec.nsec] [component]: message
ROS2_SPDLOG_RE = re.compile(
    r"^\[(DEBUG|INFO|WARN|WARNING|ERROR|FATAL|CRITICAL)\]\s+\[([0-9]+(?:\.[0-9]+)?)\]\s+\[([^\]]+)\]:\s*(.*)$",
    re.IGNORECASE,
)

# Regex 2: ISO-8601: [2026-12-21 18:00:00.123456] [LEVEL] [component]: message
ISO_LOG_RE = re.compile(
    r"^\[?(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\]?\s+\[?(DEBUG|INFO|WARN|WARNING|ERROR|FATAL|CRITICAL)\]?\s+(?:\[([^\]]+)\]:?|([a-zA-Z0-9_\-\.]+):)?\s*(.*)$",
    re.IGNORECASE,
)

# Regex 3: Bracketed level + component, no timestamp: [LEVEL] [component]: message
LEVEL_COMP_RE = re.compile(
    r"^\[(DEBUG|INFO|WARN|WARNING|ERROR|FATAL|CRITICAL)\]\s+(?:\[([^\]]+)\]:?|([a-zA-Z0-9_\-\.]+):)\s*(.*)$",
    re.IGNORECASE,
)

# Regex 4: Bracketed level, message only: [LEVEL] message
LEVEL_ONLY_RE = re.compile(
    r"^\[(DEBUG|INFO|WARN|WARNING|ERROR|FATAL|CRITICAL)\]\s+(.*)$",
    re.IGNORECASE,
)

# Regex 5: Colon style: LEVEL:component: message or LEVEL: message
COLON_STYLE_RE = re.compile(
    r"^(DEBUG|INFO|WARN|WARNING|ERROR|FATAL|CRITICAL):\s*(?:([a-zA-Z0-9_\-\.]+):\s*)?(.*)$",
    re.IGNORECASE,
)


def parse_epoch_seconds_to_ns_and_dt(sec_str: str) -> tuple[int, datetime]:
    """Parse epoch seconds string with optional fraction into (nanoseconds, datetime UTC)."""
    if "." in sec_str:
        parts = sec_str.split(".", 1)
        sec = int(parts[0])
        frac_str = parts[1].ljust(9, "0")[:9]
        ns = sec * 1_000_000_000 + int(frac_str)
        us = int(frac_str[:6])
    else:
        sec = int(sec_str)
        ns = sec * 1_000_000_000
        us = 0
    dt = datetime.fromtimestamp(sec, tz=timezone.utc).replace(microsecond=us)
    return ns, dt


def parse_iso_timestamp(iso_str: str) -> tuple[int, datetime]:
    """Parse ISO-8601 timestamp string into (nanoseconds, datetime UTC)."""
    cleaned = iso_str.replace(",", ".").replace(" ", "T")
    if not cleaned.endswith("Z") and "+" not in cleaned and "-" not in cleaned[10:]:
        cleaned += "Z"
    if cleaned.endswith("Z"):
        dt = datetime.fromisoformat(cleaned[:-1]).replace(tzinfo=timezone.utc)
    else:
        dt = datetime.fromisoformat(cleaned)
    ns = int(dt.timestamp() * 1_000_000_000)
    return ns, dt


class TextLogParser(BaseLogParser):
    """Line-by-line streaming parser for robotics text logs."""

    def __init__(self, batch_size: int = 1000):
        self.batch_size = batch_size
        self.parse_error_count = 0
        self.parse_errors: List[dict] = []
        self.processed_records = 0
        self.bytes_read = 0

    def parse_line(
        self,
        raw_line: str,
        line_no: int,
        robot_id: Optional[str] = None,
    ) -> Optional[NormalizedLog]:
        """Parse a single text line into NormalizedLog or record a malformed error."""
        line = raw_line.strip()
        if not line:
            return None

        # 1. Check ROS 2 spdlog format
        m_ros = ROS2_SPDLOG_RE.match(line)
        if m_ros:
            raw_level, sec_str, comp, msg = m_ros.groups()
            level = LEVEL_MAPPING.get(raw_level.upper(), "INFO")
            ns, dt = parse_epoch_seconds_to_ns_and_dt(sec_str)
            record_hash = hashlib.sha256(
                f"{ns}|{comp}|{level}|{msg}".encode("utf-8")
            ).hexdigest()
            return NormalizedLog(
                timestamp_ns=ns,
                timestamp=dt,
                level=level,
                component=comp,
                message=msg,
                record_hash=record_hash,
                source_ref=f"line:{line_no}",
                clock_source="wall_utc",
                robot_id=robot_id,
                raw_timestamp=sec_str,
            )

        # 2. Check ISO-8601 format
        m_iso = ISO_LOG_RE.match(line)
        if m_iso:
            iso_str, raw_level, comp1, comp2, msg = m_iso.groups()
            comp = comp1 or comp2 or "system"
            level = LEVEL_MAPPING.get(raw_level.upper(), "INFO")
            try:
                ns, dt = parse_iso_timestamp(iso_str)
            except Exception:
                ns = 0
                dt = datetime.now(timezone.utc)
            record_hash = hashlib.sha256(
                f"{ns}|{comp}|{level}|{msg}".encode("utf-8")
            ).hexdigest()
            return NormalizedLog(
                timestamp_ns=ns,
                timestamp=dt,
                level=level,
                component=comp,
                message=msg,
                record_hash=record_hash,
                source_ref=f"line:{line_no}",
                clock_source="wall_utc",
                robot_id=robot_id,
                raw_timestamp=iso_str,
            )

        # 3. Check level + component without timestamp
        m_comp = LEVEL_COMP_RE.match(line)
        if m_comp:
            raw_level, comp1, comp2, msg = m_comp.groups()
            comp = comp1 or comp2 or "system"
            level = LEVEL_MAPPING.get(raw_level.upper(), "INFO")
            dt = datetime.now(timezone.utc)
            ns = 0
            record_hash = hashlib.sha256(
                f"{ns}|{comp}|{level}|{msg}".encode("utf-8")
            ).hexdigest()
            return NormalizedLog(
                timestamp_ns=ns,
                timestamp=dt,
                level=level,
                component=comp,
                message=msg,
                record_hash=record_hash,
                source_ref=f"line:{line_no}",
                clock_source="missing",
                robot_id=robot_id,
                raw_timestamp=None,
            )

        # 4. Check level only
        m_level = LEVEL_ONLY_RE.match(line)
        if m_level:
            raw_level, msg = m_level.groups()
            level = LEVEL_MAPPING.get(raw_level.upper(), "INFO")
            dt = datetime.now(timezone.utc)
            ns = 0
            comp = "system"
            record_hash = hashlib.sha256(
                f"{ns}|{comp}|{level}|{msg}".encode("utf-8")
            ).hexdigest()
            return NormalizedLog(
                timestamp_ns=ns,
                timestamp=dt,
                level=level,
                component=comp,
                message=msg,
                record_hash=record_hash,
                source_ref=f"line:{line_no}",
                clock_source="missing",
                robot_id=robot_id,
                raw_timestamp=None,
            )

        # 5. Check colon style
        m_colon = COLON_STYLE_RE.match(line)
        if m_colon:
            raw_level, comp, msg = m_colon.groups()
            comp = comp or "system"
            level = LEVEL_MAPPING.get(raw_level.upper(), "INFO")
            dt = datetime.now(timezone.utc)
            ns = 0
            record_hash = hashlib.sha256(
                f"{ns}|{comp}|{level}|{msg}".encode("utf-8")
            ).hexdigest()
            return NormalizedLog(
                timestamp_ns=ns,
                timestamp=dt,
                level=level,
                component=comp,
                message=msg,
                record_hash=record_hash,
                source_ref=f"line:{line_no}",
                clock_source="missing",
                robot_id=robot_id,
                raw_timestamp=None,
            )

        # Malformed line: record error without crashing
        self.parse_error_count += 1
        if len(self.parse_errors) < 50:
            self.parse_errors.append({
                "line_no": line_no,
                "raw": raw_line[:200],
                "error": "Unrecognized robotics log line pattern",
            })
        return None

    def parse(
        self,
        file_path: str,
        file_id: int | str,
        robot_id_override: Optional[str] = None,
        cancel_check: Optional[Callable[[], bool]] = None,
    ) -> Generator[List[NormalizedLog], None, None]:
        """Stream log records from file_path in batches.

        Reads line-by-line iteratively without loading the file into memory.
        """
        batch: List[NormalizedLog] = []
        self.processed_records = 0
        self.bytes_read = 0

        with open(file_path, "r", encoding="utf-8", errors="replace") as f:
            for line_no, raw_line in enumerate(f, start=1):
                if cancel_check and cancel_check():
                    break
                self.bytes_read += len(raw_line.encode("utf-8", errors="replace"))

                norm = self.parse_line(raw_line, line_no, robot_id_override)
                if norm is not None:
                    batch.append(norm)
                    self.processed_records += 1

                if len(batch) >= self.batch_size:
                    yield batch
                    batch = []

            if batch:
                yield batch
