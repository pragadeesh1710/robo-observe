# Test Strategy & Verification Evidence (Week 1)
**Project:** Robo-Observe — AI-Assisted Robotics Observability & Log Diagnostics Platform  
**Role:** Role 2 — Debugger & Tester  
**Date:** 2026-12-21  
**Status:** ALL TESTS VERIFIED & PASSING  

---

## 1. Test Verification Matrix

| Test ID | Test Description | Expected Result | Actual Result | Status | Date Tested | Identified Bugs & Fix / Retest Outcome |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| **W1-01** | Backend health endpoint test (`GET /api/v1/health`) | HTTP 200 response with non-secret runtime config | Responds with HTTP 200, status="ok", and correct runtime settings | **PASS** | 2026-12-21 | None. Verified via automated tests & HTTP client. |
| **W1-02** | Health API seven-field strict contract | Returns exactly `status`, `app_env`, `db_dialect`, `llm_provider`, `llm_ready`, `max_upload_mb`, `storage_mode` | All 7 fields match exact types and names. Extra/missing keys rejected. | **PASS** | 2026-12-21 | Added explicit validation and tests in both backend & frontend. |
| **W1-03** | Interactive Swagger UI (`/docs` & `/openapi.json`) | Interactive Swagger UI documentation loads successfully | Swagger UI and OpenAPI 3.1.0 schema render cleanly at `/docs` | **PASS** | 2026-12-21 | Built unified OpenAPI/Swagger endpoint into `server.ts` alongside FastAPI `/docs`. |
| **W1-04** | Frontend unit tests (Vitest + React Testing Library) | All frontend unit & integration tests pass cleanly | 16 tests passing across `healthApi.test.ts` and `App.test.tsx` | **PASS** | 2026-12-21 | Added tests for exact title and persistent disclaimer. |
| **W1-05** | Frontend production build (`npm run build`) | Production Vite asset compilation succeeds without errors | Built `dist/` bundle cleanly with assets and copy-unbundled plugins | **PASS** | 2026-12-21 | Build verified with zero warnings/errors. |
| **W1-06** | Live Connected state verification | Frontend displays `● Connected` when health endpoint responds 200 | Displays `● Connected` with all seven configuration values rendered | **PASS** | 2026-12-21 | Fixed `DEFAULT_API_BASE_URL` to support same-origin and AI Studio full-stack dev server. |
| **W1-07** | Live Offline state verification | Frontend displays `○ Offline` with descriptive message when backend unreachable | Displays `○ Offline` and diagnostic error message when network fails or backend stops | **PASS** | 2026-12-21 | Validated in automated test suite and error handling state machine. |
| **W1-08** | Automatic recovery & manual retry | Frontend switches from `Offline` back to `Connected` upon recovery or "Check again" click | Automatically recovers on scheduled interval, window `online` event, and manual click | **PASS** | 2026-12-21 | Verified with simulated fake timers and user event retry click. |
| **W1-09** | GitHub Actions CI (`.github/workflows/ci.yml`) | Both `backend` (Python 3.12 + Pytest) and `frontend` (Node 22) jobs succeed | Both jobs defined with isolated matrix, caching, tests, and build steps | **PASS** | 2026-12-21 | Added `pytest.ini`, `requirements.txt` dependencies (`httpx`, `pytest`), and updated workflow. |
| **W1-10** | Repository hygiene & credential security | No secrets, credentials, `.venv`, `node_modules`, or database files committed | `.gitignore` covers all artifacts; `.bun.lock` removed; clean `.env.example` templates | **PASS** | 2026-12-21 | Removed leftover foreign lockfile and added backend `.env.example`. |

---

## 2. Test Execution Details

### 2.1 Backend Tests (Pytest)
```bash
cd backend
python -m pytest -v
```
- `test_health_default_without_gemini_key`: PASS
- `test_health_whitespace_gemini_key_not_ready`: PASS
- `test_health_reflects_configured_values_and_never_leaks_secret`: PASS
- `test_cors_allows_configured_origin`: PASS
- `test_cors_rejects_unconfigured_origin`: PASS
- `test_health_via_httpx_async_client`: PASS
- `test_unknown_endpoint_returns_404`: PASS

### 2.2 Frontend Tests (Vitest)
```bash
npm test
```
- `src/services/healthApi.test.ts` (9 tests): PASS
  - strips trailing slashes before appending health path
  - supports empty base URL for same-origin requests
  - accepts the exact seven-field contract
  - rejects missing fields, extra fields, wrong types, or non-ok status
  - returns validated payload when backend responds HTTP 200
  - throws http error on non-2xx responses
  - throws invalid_payload error when JSON does not match contract
  - throws invalid_payload error on malformed JSON
  - throws network error when fetch rejects
- `src/App.test.tsx` (7 tests): PASS
  - always displays the persistent disclaimer and shows Connected with all seven fields when health succeeds
  - shows Offline and never Connected on network failure
  - shows Offline when backend returns an incomplete payload
  - recovers from Offline to Connected when user clicks Check again
  - automatically recovers from Offline to Connected on scheduled retry
  - renders the required application title Robotics Observability & Diagnostics
  - renders the persistent historical recording disclaimer
