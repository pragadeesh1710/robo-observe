"""SQLAlchemy 2.0 ORM models for Robo-Observe.

Implements all eight relational models:
1. uploaded_files
2. ingestion_jobs
3. recorded_topics
4. log_records (with record_hash)
5. telemetry_points
6. diagnostic_summaries
7. chat_sessions
8. chat_messages
"""

from datetime import datetime, timezone
from typing import List, Optional

from sqlalchemy import BigInteger, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def utc_now() -> datetime:
    """Return current timestamp with UTC timezone."""
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    """Base class for all SQLAlchemy 2.0 declarative models."""
    pass


class UploadedFile(Base):
    """Uploaded robotics log and recording archive metadata."""

    __tablename__ = "uploaded_files"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    file_path: Mapped[str] = mapped_column(String(1024), nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    file_hash: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True, default=None)
    mime_type: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    storage_mode: Mapped[str] = mapped_column(String(50), nullable=False, default="local")
    data_origin: Mapped[str] = mapped_column(String(50), nullable=False, default="real")
    status: Mapped[str] = mapped_column(String(50), nullable=False, default="uploaded")
    total_records: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    # Relationships with cascading deletes
    ingestion_jobs: Mapped[List["IngestionJob"]] = relationship(
        back_populates="file",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    recorded_topics: Mapped[List["RecordedTopic"]] = relationship(
        back_populates="file",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    log_records: Mapped[List["LogRecord"]] = relationship(
        back_populates="file",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    telemetry_points: Mapped[List["TelemetryPoint"]] = relationship(
        back_populates="file",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    diagnostic_summaries: Mapped[List["DiagnosticSummary"]] = relationship(
        back_populates="file",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class IngestionJob(Base):
    """Asynchronous ingestion and parsing task state."""

    __tablename__ = "ingestion_jobs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    file_id: Mapped[int] = mapped_column(
        ForeignKey("uploaded_files.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    status: Mapped[str] = mapped_column(String(50), nullable=False, default="pending", index=True)
    stage: Mapped[str] = mapped_column(String(50), nullable=False, default="queued")
    progress_pct: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    total_topics: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    total_messages: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    processed_records: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    parse_error_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    parse_errors_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True, default=None)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
        nullable=False,
    )

    file: Mapped["UploadedFile"] = relationship(back_populates="ingestion_jobs")


class RecordedTopic(Base):
    """ROS / MCAP message topic recorded within a log file."""

    __tablename__ = "recorded_topics"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    file_id: Mapped[int] = mapped_column(
        ForeignKey("uploaded_files.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    topic_name: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    message_type: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    message_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    file: Mapped["UploadedFile"] = relationship(back_populates="recorded_topics")


class LogRecord(Base):
    """Individual robot log statement with level, component, message, and hash."""

    __tablename__ = "log_records"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    file_id: Mapped[int] = mapped_column(
        ForeignKey("uploaded_files.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    timestamp: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
        index=True,
    )
    level: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    component: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    record_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    timestamp_ns: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True, index=True)
    raw_timestamp: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    clock_source: Mapped[str] = mapped_column(String(50), nullable=False, default="wall_utc")
    robot_id: Mapped[Optional[str]] = mapped_column(String(128), nullable=True, index=True)
    source_ref: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)

    file: Mapped["UploadedFile"] = relationship(back_populates="log_records")


class TelemetryPoint(Base):
    """Time-series sensor or numerical metric extraction."""

    __tablename__ = "telemetry_points"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    file_id: Mapped[int] = mapped_column(
        ForeignKey("uploaded_files.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    topic_name: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    timestamp: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
        index=True,
    )
    metric_name: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    metric_value: Mapped[float] = mapped_column(Float, nullable=False)
    payload: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    file: Mapped["UploadedFile"] = relationship(back_populates="telemetry_points")


class DiagnosticSummary(Base):
    """Automated anomaly analysis and diagnostics overview."""

    __tablename__ = "diagnostic_summaries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    file_id: Mapped[int] = mapped_column(
        ForeignKey("uploaded_files.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    status: Mapped[str] = mapped_column(String(50), nullable=False, default="completed")
    summary_text: Mapped[str] = mapped_column(Text, nullable=False)
    anomaly_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    generated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        nullable=False,
    )

    file: Mapped["UploadedFile"] = relationship(back_populates="diagnostic_summaries")


class ChatSession(Base):
    """Interactive diagnosis conversation thread."""

    __tablename__ = "chat_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False, default="New Diagnostic Session")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utc_now,
        onupdate=utc_now,
        nullable=False,
    )

    messages: Mapped[List["ChatMessage"]] = relationship(
        back_populates="session",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class ChatMessage(Base):
    """Single question or diagnostic explanation within a chat session."""

    __tablename__ = "chat_messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[int] = mapped_column(
        ForeignKey("chat_sessions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    role: Mapped[str] = mapped_column(String(50), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    token_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    session: Mapped["ChatSession"] = relationship(back_populates="messages")
