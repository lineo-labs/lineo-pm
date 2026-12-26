"""The migrations build the schema the models describe."""

import sqlalchemy as sa
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext

from src.db.database import BACKEND_DIR
from src.db.models import Base


def _alembic(connection) -> Config:
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    config.attributes["connection"] = connection
    return config


def test_migrations_match_the_models_and_can_be_undone(tmp_path):
    engine = sa.create_engine(f"sqlite:///{tmp_path}/fresh.db")
    with engine.begin() as connection:
        command.upgrade(_alembic(connection), "head")
    with engine.connect() as connection:
        assert compare_metadata(MigrationContext.configure(connection), Base.metadata) == []
    with engine.begin() as connection:
        command.downgrade(_alembic(connection), "base")
    assert set(sa.inspect(engine).get_table_names()) == {"alembic_version"}
