"""Alembic environment: uses the app's DATABASE_URL and model metadata.

`src.db.database.init_db` passes an open connection through
`config.attributes["connection"]` so migrations run in-process at startup.
"""

from logging.config import fileConfig

from alembic import context
from sqlalchemy import create_engine

from src.db.models import Base
from src.setup import setup

config = context.config
target_metadata = Base.metadata


def run_migrations_offline() -> None:
    context.configure(url=setup.DATABASE_URL, target_metadata=target_metadata, literal_binds=True,
                      render_as_batch=True)
    with context.begin_transaction():
        context.run_migrations()


def _run(connection) -> None:
    context.configure(connection=connection, target_metadata=target_metadata, render_as_batch=True)
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    connection = config.attributes.get("connection")
    if connection is not None:
        _run(connection)
        return
    if config.config_file_name is not None:
        fileConfig(config.config_file_name)
    with create_engine(setup.DATABASE_URL).connect() as connection:
        _run(connection)
        connection.commit()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
