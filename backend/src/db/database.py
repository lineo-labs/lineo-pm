"""Database engine and session utilities.

This module builds the SQLAlchemy engine, exposes a session factory and
provides helpers to migrate the database schema with Alembic.
"""

from pathlib import Path

from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from src.setup import setup

BACKEND_DIR = Path(__file__).resolve().parents[2]


def _build_engine(database_url: str):
    """Create and return a SQLAlchemy engine for `database_url`."""
    if database_url.startswith("sqlite"):
        engine = create_engine(database_url, echo=setup.SQL_ECHO, connect_args={"check_same_thread": False})

        @event.listens_for(engine, "connect")
        def _enable_foreign_keys(dbapi_connection, _record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

        return engine
    return create_engine(database_url, echo=setup.SQL_ECHO, pool_pre_ping=True)


engine = _build_engine(setup.DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def init_db():
    """Bring the database schema to the latest Alembic revision."""
    from alembic import command
    from alembic.config import Config

    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    with engine.begin() as connection:
        config.attributes["connection"] = connection
        command.upgrade(config, "head")


def get_db():
    """Yield a database session and ensure it is closed afterwards."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
