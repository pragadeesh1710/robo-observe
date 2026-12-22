## Implemented Endpoints (Week 1–2)

### `GET /api/v1/health`
- **Summary:** Get Health — return backend service health and non-secret runtime configuration.
- **Direct Backend URL:** `http://127.0.0`
- **Frontend Proxy URL:** `http://localhost:3000/api/v1/health` (proxied via Express; returns `cache-control: no-store`)
- **HTTP Status:** `200 OK`
- **Content-Type:** `application/json`
- **Response Schema (`HealthResponse`):**

| Field | Type | Verified Example |
| :--- | :--- | :--- |
| `status` | `string` | `"ok"` |
| `app_env` | `string` | `"local"` |
| `db_dialect` | `string` | `"sqlite"` |
| `llm_provider` | `string` | `"gemini"` |
| `llm_ready` | `boolean` | `false` |
| `max_upload_mb` | `integer` | `150` |
| `storage_mode` | `string` | `"local"` |
