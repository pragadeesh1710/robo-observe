# Project State & Execution Record (Week 1 & Week 2)
**Project:** Robo-Observe — AI-Assisted Robotics Observability & Log Diagnostics Platform  
**Current Milestone:** Week 2 — P-03: SQLAlchemy 2.0 Schema, SQLite WAL, FTS5 & API Contracts  
**Overall Status:** IN PROGRESS — Week 2 Review Remediation Applied; Pending Python 3.12 CI Verification  

---

## 1. Week 2 (P-03) Objectives Status

| Objective ID | Requirement Description | Implementation Status | Verification Status |
| :---: | :--- | :---: | :---: |
| P-03.1 | Add SQLAlchemy 2.0 to `backend/requirements.txt` | Completed | Verified on Python 3.13; pending Python 3.12 CI |
| P-03.2 | Configure single reusable engine, session factory, and SQLite PRAGMA listener (`session.py`) | Completed | Pending Python 3.12 CI |
| P-03.3 | Implement all 8 SQLAlchemy 2.0 models (`models.py`) with exact relationships & cascades | Completed | Pending Python 3.12 CI |
| P-03.4 | Idempotent table creation, SQLite WAL mode, and FTS5 triggers (`init_db.py`) | Completed | Verified on Python 3.13; pending Python 3.12 CI |
| P-03.5 | Integrate `init_db()` into FastAPI lifespan reusing shared engine with shutdown disposal (`main.py`) | Completed (Updated) | Pending re-run in Python 3.12 |
| P-03.6 | Automated database test suite (`backend/tests/test_db.py` — 10 tests) | Completed (Updated) | 8/8 passed before Tests 9–10; pending re-run |
| P-03.7 | API contracts documentation (`docs/API_CONTRACTS.md`) aligned to schema & health route | Completed (Updated) | Reviewed |
| P-03.8 | Architecture documentation (`docs/ARCHITECTURE.md`) with recorded implementation defaults | Completed (Updated) | Reviewed |

---

## 2. Issue & Bug Resolution Record

### Week 1
1. **BUG-W1-01: Foreign Lockfile Present in Repository** — Removed `bun.lock` to standardize on npm.
2. **BUG-W1-02: Missing Test Dependencies in `backend/requirements.txt`** — Added `httpx>=0.27.0`, `pytest>=8.3.0`, and `sqlalchemy>=2.0.0`.
3. **BUG-W1-03: Missing `backend/pytest.ini`** — Created `backend/pytest.ini` (unused `asyncio_mode` option subsequently removed to eliminate Pytest config warning).
4. **BUG-W1-04: Fixed Localhost 8000 URL in AI Studio Container** — Added Express `server.ts` wrapper mounting `/api/v1/health` alongside Vite middlewares on port 3000 with `DEFAULT_API_BASE_URL = ''`.
5. **BUG-W1-05: Missing Exact Title Test** — Updated `src/App.tsx` and added explicit title & disclaimer tests in `src/App.test.tsx`.

### Week 2 Review Remediation
1. **BUG-W2-01: Duplicate Database Engine & Missing Disposal (`backend/app/main.py`)** — Updated `create_app()` to reuse `app.db.session.engine` on default settings, store the active engine on `app.state.db_engine`, and call `dispose()` during lifespan shutdown. Added `test_10_default_app_reuses_shared_db_engine`.
2. **BUG-W2-02: API Contract Mismatches (`docs/API_CONTRACTS.md`)** — Clarified that `backend/app/api/v1/health.py` does not explicitly set `Cache-Control: no-store` (only `server.ts` sets it in preview), labeled future endpoints as provisional placeholders, changed `file_id` examples from integer to `String(36)` UUID4, and included all five log levels (`DEBUG`, `INFO`, `WARN`, `ERROR`, `FATAL`).
3. **BUG-W2-03: Missing `package-lock.json` for CI `npm ci`** — Generated root `package-lock.json` matching `package.json`.
4. **BUG-W2-04: Undocumented Schema Defaults (`docs/ARCHITECTURE.md`)** — Documented `ChatSession.title` default, UTC timestamp defaults, scalar defaults, chat session independence, and engine lifecycle choices as explicit implementation decisions.
5. **BUG-W2-05: Incomplete Schema & Cascade Test Coverage (`backend/tests/test_db.py`)** — Added Test 9 covering `uploaded_files` columns/nullability, all five `uploaded_files` cascade deletes, and `chat_sessions` -> `chat_messages` cascade delete.

---

## 3. Latest Test Results
- **Vitest (Frontend):** 16 / 16 tests passing across `src/services/healthApi.test.ts` (9) and `src/App.test.tsx` (7).
- **TypeScript (`npm run lint`):** Exits with code 0 (zero errors).
- **Production Build (`npm run build`):** Succeeds cleanly in `dist/`.
- **Pytest (Backend):** Prior Python 3.13 run passed 15 / 15 (`test_health.py`: 7, `test_db.py`: 8). Tests 9 and 10 were added subsequently and require re-execution in Python 3.12 (this workspace container does not have `pytest` installed).

---

## 4. Pending Tasks & Remaining Blockers
- **Pending Verification:** Re-run `pytest -v` locally on Python 3.12 (expected: 17 tests — 7 health + 10 database) and verify the GitHub Actions CI run (`backend` Python 3.12 + `frontend` Node 22 with `npm ci`).
- **Open Specifications:** Confirm the full endpoint blueprint and `Cache-Control` header policy listed in `docs/API_CONTRACTS.md` before starting Week 3.
