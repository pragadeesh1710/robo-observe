"""SQLAlchemy 2.0 database engine, session factory, and SQLite connection listeners."""

from collections.abc import Generator
from sqlite3 import Connection as SQLite3Connection

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.config import get_settings


def configure_sqlite_pragmas(target_engine: Engine) -> None:
    """Attach connect event listener to enforce WAL journal mode and foreign keys on SQLite."""
    @event.listens_for(target_engine, "connect")
    def set_sqlite_pragma(dbapi_connection: object, _connection_record: object) -> None:
        if isinstance(dbapi_connection, SQLite3Connection):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA journal_mode=WAL;")
            cursor.execute("PRAGMA foreign_keys=ON;")
            cursor.close()


def create_db_engine(database_url: str | None = None) -> Engine:
    """Create a configured SQLAlchemy 2.0 Engine instance."""
    url = database_url or get_settings().database_url
    connect_args: dict[str, object] = {}
    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False

    new_engine = create_engine(
        url,
        connect_args=connect_args,
        echo=False,
        future=True,
    )
    if url.startswith("sqlite"):
        configure_sqlite_pragmas(new_engine)
    return new_engine


engine = create_db_engine()
SessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    bind=engine,
    class_=Session,
    expire_on_commit=False,
)


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a database session that is safely closed after request."""
    session = SessionLocal()
    try:
        yield session
    finally:
        session.close()
