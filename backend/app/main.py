"""FastAPI application factory and entrypoint for Robo-Observe."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session, sessionmaker

from app.api.v1.health import router as health_router
from app.ingestion.routes import router as ingestion_router
from app.config import Settings, get_settings
from app.db.init_db import init_db
from app.db.session import create_db_engine, get_db, engine as default_engine


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build and configure the FastAPI application instance."""
    runtime_settings = settings if settings is not None else get_settings()
    use_default_engine = (
        settings is None or runtime_settings.database_url == str(default_engine.url)
    )
    app_engine = (
        default_engine
        if use_default_engine
        else create_db_engine(runtime_settings.database_url)
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        # Initialise database tables and FTS5 triggers during startup.
        # Errors are intentionally not swallowed so failure is evident immediately.
        init_db(app_engine)
        try:
            yield
        finally:
            if not use_default_engine:
                app_engine.dispose()

    application = FastAPI(
        title="Robo-Observe API",
        version="0.1.0",
        description=(
            "Backend foundation for Robo-Observe — AI-Assisted Robotics "
            "Observability & Log Diagnostics Platform."
        ),
        lifespan=lifespan,
    )
    application.state.db_engine = app_engine

    application.add_middleware(
        CORSMiddleware,
        allow_origins=runtime_settings.cors_origins_list,
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    if settings is not None:
        application.dependency_overrides[get_settings] = lambda: runtime_settings

    if not use_default_engine:
        custom_session_factory = sessionmaker(
            autocommit=False,
            autoflush=False,
            bind=app_engine,
            class_=Session,
            expire_on_commit=False,
        )

        def _get_custom_db():
            session = custom_session_factory()
            try:
                yield session
            finally:
                session.close()

        application.dependency_overrides[get_db] = _get_custom_db

    application.include_router(health_router, prefix="/api/v1")
    application.include_router(ingestion_router, prefix="/api/v1")
    return application


app = create_app()
