# API Contracts & Endpoint Specifications
**Project:** Robo-Observe — AI-Assisted Robotics Observability & Log Diagnostics Platform  
**Base URL:** `/api/v1`  
**Current Milestone:** Week 2 (P-03: Database Initialization & Schema Definition)  

---

## 1. Established API Conventions

* **Response Format:** All endpoint responses are returned in UTF-8 JSON (`Content-Type: application/json`).
* **Timestamp Standard:** All timestamps are formatted as ISO 8601 strings in UTC (e.g., `2026-12-21T18:00:00Z`).
* **Status Codes:** Standard HTTP semantics:
  * `200 OK`: Request succeeded.
  * `201 Created`: Resource successfully created.
  * `400 Bad Request`: Validation failure or malformed payload.
  * `404 Not Found`: Target resource does not exist.
  * `500 Internal Server Error`: Unhandled server-side exception.
* **Security & Credential Transparency:** Secret keys (e.g., `GEMINI_API_KEY`) are never exposed in any request or response body.

---

## 2. Implemented Endpoints

### 2.1 `GET /api/v1/health`
Returns backend service health, runtime environment mode, and non-sensitive configuration state.

* **Method:** `GET`
* **Path:** `/api/v1/health`
* **Authentication:** None (Public)
* **Request Headers:**
  * `Accept: application/json`
* **Response Status:** `200 OK`
* **Response Headers:**
  * `Content-Type: application/json`
  * *(Note: `backend/app/api/v1/health.py` does not explicitly set `Cache-Control`; the local Express preview wrapper `server.ts` adds `Cache-Control: no-store`.)*
* **Strict Seven-Field Response Contract:**
  ```json
  {
    "status": "ok",
    "app_env": "local",
    "db_dialect": "sqlite",
    "llm_provider": "gemini",
    "llm_ready": false,
    "max_upload_mb": 150,
    "storage_mode": "local"
  }
  ```
* **Field Specifications:**
  | Field | Type | Description |
  | :--- | :--- | :--- |
  | `status` | `string` | Always `"ok"` under normal running conditions. |
  | `app_env` | `string` | Active environment identifier (`local`, `staging`, `production`). |
  | `db_dialect` | `string` | Database engine dialect (`sqlite`). |
  | `llm_provider` | `string` | Configured AI provider identifier (`gemini`). |
  | `llm_ready` | `boolean` | `true` only when a non-empty `GEMINI_API_KEY` is present. |
  | `max_upload_mb` | `integer` | Maximum permissible file upload size in megabytes. |
  | `storage_mode` | `string` | Storage backend driver (`local`). |

---

## 3. Provisional / Planned Endpoints (Not Implemented — Not Final Contracts)

> **Important:** None of the endpoints below are implemented yet. Request shapes, response payloads, field names, and status codes are **provisional placeholders** aligned to the current `docs/ARCHITECTURE.md` schema types and are **not** locked contracts until their original specification is confirmed.

### 3.1 `POST /api/v1/files/upload` *(Provisional — Week 3)*
* **Method:** `POST`
* **Purpose:** Upload a robotics log file (e.g., MCAP or ROS bag).
* **Provisional Request:** `multipart/form-data` with `file: UploadFile`.
* **Provisional Response (`201 Created`):**
  ```json
  {
    "file_id": "550e8400-e29b-41d4-a716-446655440000",
    "filename": "robot_run_01.mcap",
    "file_size_bytes": 1048576,
    "status": "pending"
  }
  ```
  *Note: `file_id` corresponds to `uploaded_files.id` (`String(36)` UUID4).*

### 3.2 `GET /api/v1/logs/search` *(Provisional — Week 4)*
* **Method:** `GET`
* **Provisional Query Parameters:**
  * `q` (`string`, required): Full-text search term queried against `log_records_fts`.
  * `file_id` (`string (UUID4)`, optional): Filter logs by specific `uploaded_files.id`.
  * `level` (`string`, optional): Filter by severity level (`DEBUG`, `INFO`, `WARN`, `ERROR`, `FATAL`).
* **Provisional Response (`200 OK`):**
  ```json
  {
    "query": "robot_navigation_timeout_test",
    "total": 1,
    "results": [
      {
        "id": 42,
        "file_id": "550e8400-e29b-41d4-a716-446655440000",
        "timestamp": "2026-12-21T18:00:00Z",
        "level": "ERROR",
        "component": "nav_controller",
        "message": "robot_navigation_timeout_test in path follower"
      }
    ]
  }
  ```

### 3.3 `POST /api/v1/chat/sessions` *(Provisional — Week 5)*
* **Method:** `POST`
* **Purpose:** Create an interactive diagnostic chat thread (`chat_sessions` is independent of `uploaded_files`).
* **Provisional Request Body:**
  ```json
  {
    "title": "Navigation timeout diagnosis"
  }
  ```
* **Provisional Response (`201 Created`):**
  ```json
  {
    "session_id": 1,
    "title": "Navigation timeout diagnosis",
    "created_at": "2026-12-21T18:00:00Z"
  }
  ```

---

## 4. Open Specifications

The following specifications remain open and must be confirmed before implementing Weeks 3–5:
1. **Complete Endpoint Blueprint:** Exact paths, request/response schemas, and HTTP status codes for the remaining planned endpoints beyond `GET /api/v1/health`.
2. **Health Cache Header Policy:** Whether `backend/app/api/v1/health.py` should explicitly emit `Cache-Control: no-store` to match `server.ts`.
3. **Log Record Pagination:** Default page size and cursor/offset format for `/api/v1/logs/search`.
4. **Telemetry Aggregation:** Specific aggregation buckets (e.g., 1-second vs 100ms resampling) for `telemetry_points`.
5. **Chunking / Streaming for Diagnostics:** Streaming protocol for AI chat responses (SSE vs WebSocket).
