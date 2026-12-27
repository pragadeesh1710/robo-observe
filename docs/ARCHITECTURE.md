# Architecture & Database Schema (Week 2 · P-03)
**Project:** Robo-Observe — AI-Assisted Robotics Observability & Log Diagnostics Platform  
**Backend:** Python 3.12 · FastAPI · SQLAlchemy 2.0  
**Storage:** SQLite (WAL mode, foreign keys enabled) with FTS5 Full-Text Search  

---

## 1. Relational Database Models (SQLAlchemy 2.0)

All tables use standard primary keys, indexed foreign keys, UTC timestamps, and explicit cascading deletion rules.

### 1.1 `uploaded_files`
Tracks uploaded MCAP, ROS bag, or robot diagnostic archive files.
* **Columns (12 total):**
  * `id` (`Integer`, PK, autoincrement): Unique file identifier.
  * `filename` (`String(255)`, NOT NULL): Stored filesystem filename.
  * `original_filename` (`String(255)`, NOT NULL): Original filename uploaded by user.
  * `file_path` (`String(1024)`, NOT NULL): Absolute or relative storage path.
  * `file_size_bytes` (`BigInteger`, NOT NULL): File size in bytes.
  * `file_hash` (`String(64)`, NULLABLE, indexed): SHA-256 deduplication and verification hash.
  * `mime_type` (`String(128)`, NULLABLE): Detected MIME type.
  * `storage_mode` (`String(50)`, NOT NULL, default `'local'`): Storage driver.
  * `data_origin` (`String(50)`, NOT NULL, default `'real'`): Origin selector (`'real'` | `'synthetic'`).
  * `status` (`String(50)`, NOT NULL, default `'uploaded'`): Upload status.
  * `total_records` (`Integer`, NOT NULL, default `0`): Parsed record count.
  * `uploaded_at` (`DateTime(timezone=True)`, NOT NULL): Upload timestamp in UTC.
* **Relationships:**
  * `ingestion_jobs` (`ON DELETE CASCADE`): Child ingestion jobs.
  * `recorded_topics` (`ON DELETE CASCADE`): Topics extracted from this file.
  * `log_records` (`ON DELETE CASCADE`): Log lines parsed from this file.
  * `telemetry_points` (`ON DELETE CASCADE`): Numeric telemetry points extracted.
  * `diagnostic_summaries` (`ON DELETE CASCADE`): Generated diagnostic summaries.

### 1.2 `ingestion_jobs`
Tracks asynchronous file ingestion and extraction state.
* **Columns:**
  * `id` (`Integer`, PK, autoincrement): Unique job identifier.
  * `file_id` (`Integer`, FK `uploaded_files.id`, `ON DELETE CASCADE`, NOT NULL, indexed): Associated file.
  * `status` (`String(50)`, NOT NULL, indexed): State (`pending`, `queued`, `running`, `completed`, `failed`).
  * `stage` (`String(50)`, NOT NULL, default `'queued'`): Execution stage.
  * `progress_pct` (`Float`, NOT NULL, default `0.0`): Progress percentage (0.0 - 100.0).
  * `total_topics` (`Integer`, NOT NULL, default `0`): Topics parsed count.
  * `total_messages` (`Integer`, NOT NULL, default `0`): Messages parsed count.
  * `processed_records` (`Integer`, NOT NULL, default `0`): Total records processed.
  * `parse_error_count` (`Integer`, NOT NULL, default `0`): Encountered parsing errors count.
  * `error_message` (`Text`, NULLABLE): Diagnostic error details if job failed.
  * `created_at` (`DateTime(timezone=True)`, NOT NULL): Job creation timestamp.
  * `updated_at` (`DateTime(timezone=True)`, NOT NULL): Last state transition timestamp.

### 1.3 `recorded_topics`
Extracted topic catalog from recorded robotics logs.
* **Columns:**
  * `id` (`Integer`, PK, autoincrement): Unique topic identifier.
  * `file_id` (`Integer`, FK `uploaded_files.id`, `ON DELETE CASCADE`, NOT NULL, indexed): Associated file.
  * `topic_name` (`String(255)`, NOT NULL, indexed): ROS topic name (e.g., `/cmd_vel`, `/odom`).
  * `message_type` (`String(255)`, NULLABLE): Topic data type definition.
  * `message_count` (`Integer`, NOT NULL, default `0`): Total messages recorded on topic.

### 1.4 `log_records`
Individual structured log records parsed from robot logs.
* **Columns:**
  * `id` (`Integer`, PK, autoincrement): Unique log record identifier.
  * `file_id` (`Integer`, FK `uploaded_files.id`, `ON DELETE CASCADE`, NOT NULL, indexed): Associated file.
  * `timestamp` (`DateTime(timezone=True)`, NOT NULL, indexed): Log timestamp.
  * `level` (`String(20)`, NOT NULL, indexed): Severity (`DEBUG`, `INFO`, `WARN`, `ERROR`, `FATAL`).
  * `component` (`String(128)`, NOT NULL, indexed): Subsystem or node name (e.g., `nav_controller`).
  * `message` (`Text`, NOT NULL): Full log message text.
  * `record_hash` (`String(64)`, NOT NULL, indexed): SHA-256 deduplication and verification hash.

### 1.5 `telemetry_points`
Extracted time-series metrics from robotics sensor streams.
* **Columns:**
  * `id` (`Integer`, PK, autoincrement): Unique telemetry point identifier.
  * `file_id` (`Integer`, FK `uploaded_files.id`, `ON DELETE CASCADE`, NOT NULL, indexed): Associated file.
  * `topic_name` (`String(255)`, NOT NULL, indexed): Originating telemetry topic.
  * `timestamp` (`DateTime(timezone=True)`, NOT NULL, indexed): Metric observation timestamp.
  * `metric_name` (`String(128)`, NOT NULL, indexed): Name of numeric sensor field.
  * `metric_value` (`Float`, NOT NULL): Observed numeric value.
  * `payload` (`Text`, NULLABLE): Optional supplementary JSON/text data.

### 1.6 `diagnostic_summaries`
Automated summaries and root-cause indicators generated for a file.
* **Columns:**
  * `id` (`Integer`, PK, autoincrement): Unique summary identifier.
  * `file_id` (`Integer`, FK `uploaded_files.id`, `ON DELETE CASCADE`, NOT NULL, indexed): Associated file.
  * `status` (`String(50)`, NOT NULL, default `completed`): Analysis status.
  * `summary_text` (`Text`, NOT NULL): Diagnostic findings text.
  * `anomaly_count` (`Integer`, NOT NULL, default `0`): Detected anomaly count.
  * `generated_at` (`DateTime(timezone=True)`, NOT NULL): Generation timestamp.

### 1.7 `chat_sessions`
Interactive diagnostic conversation sessions.
* **Columns:**
  * `id` (`Integer`, PK, autoincrement): Unique conversation session identifier.
  * `title` (`String(255)`, NOT NULL): Human-readable session title.
  * `created_at` (`DateTime(timezone=True)`, NOT NULL): Session creation timestamp.
  * `updated_at` (`DateTime(timezone=True)`, NOT NULL): Last activity timestamp.
* **Relationships:**
  * `messages` (`ON DELETE CASCADE`): Child chat messages.

### 1.8 `chat_messages`
Individual dialog turns within a diagnostic chat session.
* **Columns:**
  * `id` (`Integer`, PK, autoincrement): Unique message identifier.
  * `session_id` (`Integer`, FK `chat_sessions.id`, `ON DELETE CASCADE`, NOT NULL, indexed): Associated session.
  * `role` (`String(50)`, NOT NULL): Author role (`user`, `assistant`, `system`).
  * `content` (`Text`, NOT NULL): Message body.
  * `created_at` (`DateTime(timezone=True)`, NOT NULL): Message creation timestamp.

---

## 2. SQLite Configuration & FTS5 Full-Text Search

### 2.1 SQLite Pragmas
Every SQLite connection executes:
* `PRAGMA journal_mode=WAL;` — Write-Ahead Logging for high-concurrency reading.
* `PRAGMA foreign_keys=ON;` — Enforces relational integrity and cascading deletes.

### 2.2 FTS5 External Content Virtual Table
To provide millisecond-latency log search without duplicating storage:
```sql
CREATE VIRTUAL TABLE IF NOT EXISTS log_records_fts USING fts5(
    message,
    component,
    content='log_records',
    content_rowid='id'
);
```

### 2.3 Idempotent Synchronization Triggers
* **AFTER INSERT:** Synchronizes new log messages and components into `log_records_fts`.
* **AFTER DELETE:** Emits FTS5 `'delete'` command to de-index deleted records automatically.

---

## 3. Implementation Decisions & Defaults

Because the original verbatim SQL DDL was not present in the repository at the start of Week 2, the following defaults, timestamp rules, and constraints in `backend/app/db/models.py` are **recorded implementation decisions** rather than original blueprint guarantees:

* **UUID Generation:** `uploaded_files.id` uses `String(36)` populated by Python `uuid.uuid4()` (`default=generate_uuid`).
* **Session Title Default:** `chat_sessions.title` defaults to `"New Diagnostic Session"`.
* **Automatic UTC Timestamps:** `default=utc_now` (and `onupdate=utc_now` on `ingestion_jobs.updated_at`) are applied to:
  * `uploaded_files.uploaded_at`
  * `ingestion_jobs.created_at`, `ingestion_jobs.updated_at`
  * `log_records.timestamp`, `log_records.created_at`
  * `telemetry_points.timestamp`
  * `diagnostic_summaries.generated_at`
  * `chat_sessions.created_at`
  * `chat_messages.created_at`
* **Scalar Defaults:** `uploaded_files.storage_mode = "local"`, `uploaded_files.status = "uploaded"`, `uploaded_files.total_records = 0`, `ingestion_jobs.status = "pending"`, `ingestion_jobs.stage = "queued"`, `ingestion_jobs.progress_pct = 0.0`, `ingestion_jobs.total_topics = 0`, `ingestion_jobs.total_messages = 0`, `recorded_topics.message_count = 0`, `diagnostic_summaries.status = "completed"`, `diagnostic_summaries.anomaly_count = 0`, and `chat_messages.token_count = 0`.
* **Chat Independence:** `chat_sessions` intentionally has no `file_id` foreign key to `uploaded_files`.
* **Engine Lifecycle:** Default startup reuses the singleton `engine` from `backend/app/db/session.py`, stores it on `app.state.db_engine`, and disposes pooled connections during FastAPI lifespan shutdown.
