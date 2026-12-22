# Robo-Observe

AI-Assisted Robotics Observability & Log Diagnostics Platform.

> **Disclaimer:** Historical Recording Snapshot — Not Live Robot Telemetry

## Week 1 Scope

All four Week 1 foundation stages are implemented:

1. **Stage 1 — Repository Foundation:** Monorepo layout, environment templates (no secrets), backend Python 3.12 package manifests, ignore rules, and documentation.
2. **Stage 2 — FastAPI Backend & Tests:** Modular Pydantic Settings configuration, `GET /api/v1/health` returning the exact seven-field response, CORS configuration, graceful handling of missing `GEMINI_API_KEY`, and Pytest + HTTPX tests.
3. **Stage 3 — Frontend Integration & Tests:** Typed health API client with strict seven-field validation, timeout/network-failure handling, Connected/Offline status with automatic recovery polling and browser `online` retry, and Vitest + React Testing Library tests.
4. **Stage 4 — GitHub Actions CI:** `.github/workflows/ci.yml` with separate `backend` (Python 3.12 + Pytest) and `frontend` (Node 22 + typecheck, test, build) jobs.

### Explicit Week 1 Non-Goals

Not implemented in Week 1:
- Database models or migrations
- File uploads
- MCAP or ROS bag parsing
- Telemetry charts or dashboard KPIs
- Log search
- AI chatbot or live LLM calls

## Repository Structure

The React + Vite frontend lives at the repository root to preserve full compatibility with the workspace runtime, alongside the standalone Python `backend/` service and GitHub Actions workflow.

```text
.
├── .env.example                 # Root environment template (no secrets)
├── .github/
│   └── workflows/
│       └── ci.yml               # Separate backend & frontend CI jobs
├── .gitignore                   # Node, Vite, Python, Pytest, and local data ignores
├── README.md                    # Project overview, setup, and verification notes
├── index.html                   # Frontend entry document
├── metadata.json                # App metadata
├── package.json                 # Frontend dependencies and scripts
├── tsconfig.json                # TypeScript configuration
├── vite.config.ts               # Vite 8 configuration
├── vitest.config.ts             # Vitest + jsdom configuration
├── src/
│   ├── App.tsx                  # Root React layout and persistent disclaimer
│   ├── App.test.tsx             # Frontend integration tests (RTL + Vitest)
│   ├── index.css                # Tailwind CSS v4 entry stylesheet
│   ├── main.tsx                 # React entry point
│   ├── config/
│   │   └── env.ts               # Frontend runtime configuration helpers
│   ├── types/
│   │   └── health.ts            # Seven-field contract types & validator
│   ├── services/
│   │   ├── healthApi.ts         # Typed GET /api/v1/health client
│   │   └── healthApi.test.ts    # API client & validator unit tests
│   ├── hooks/
│   │   └── useBackendHealth.ts  # Connected/Offline state + automatic recovery
│   ├── components/
│   │   ├── BackendStatusPanel.tsx
│   │   └── StageOverview.tsx
│   └── test/
│       └── setup.ts             # jest-dom setup & RTL cleanup
└── backend/
    ├── .env.example             # Backend environment template (no secrets)
    ├── pyproject.toml           # Python 3.12 metadata and Pytest config
    ├── requirements.txt         # Runtime dependencies (FastAPI, Uvicorn, Pydantic Settings)
    ├── requirements-dev.txt     # Test dependencies (Pytest, HTTPX)
    ├── app/
    │   ├── __init__.py
    │   ├── config.py            # Pydantic Settings & CORS origin parsing
    │   ├── schemas.py           # Strict seven-field HealthResponse model
    │   ├── main.py              # FastAPI app factory & CORS middleware
    │   └── api/
    │       ├── __init__.py
    │       └── v1/
    │           ├── __init__.py
    │           └── health.py    # GET /api/v1/health router
    └── tests/
        ├── __init__.py
        └── test_health.py       # Pytest + HTTPX tests
```

## Health Endpoint Contract

`GET /api/v1/health` returns exactly these seven fields populated from environment configuration:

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

- `llm_ready` evaluates to `true` only when `GEMINI_API_KEY` is present and non-whitespace. Missing credentials never crash the backend and are never exposed in responses.
- The frontend reports **Connected** only after an HTTP 200 response passes strict validation of all seven fields and types.

## Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `http://127.0.0.1:8000` | Frontend base URL for backend requests |
| `APP_ENV` | `local` | Reported in `app_env` |
| `DB_DIALECT` | `sqlite` | Reported in `db_dialect` |
| `LLM_PROVIDER` | `gemini` | Reported in `llm_provider` |
| `GEMINI_API_KEY` | *(unset)* | Optional; determines `llm_ready` |
| `MAX_UPLOAD_MB` | `150` | Reported in `max_upload_mb` |
| `STORAGE_MODE` | `local` | Reported in `storage_mode` |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated allowed browser origins |

## Local Development & Verification

### 1. Backend (Python 3.12)

```bash
cd backend
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Run backend tests:

```bash
cd backend
pytest -v
```

### 2. Frontend (Node.js 22)

```bash
npm install
npm run dev
```

Run frontend checks:

```bash
npm run lint
npm test
npm run build
```

Note: If running Vite locally on port `3000` against FastAPI on port `8000`, add `http://localhost:3000` to `CORS_ORIGINS` in `backend/.env`.
