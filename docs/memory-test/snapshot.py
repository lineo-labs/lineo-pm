"""Copy the memory of a Lineo on Postgres (read only) into the SQLite file at DATABASE_URL: see the README."""
import os

from sqlalchemy import create_engine

import src.db.models  # noqa: F401  (registers the tables)
from src.db.database import engine as target, init_db
from src.db.models import Base

init_db()
source = create_engine(os.environ["LINEO_SOURCE_URL"],
                       connect_args={"options": "-c default_transaction_read_only=on"})
with source.connect() as read, target.connect() as write:
    write.exec_driver_sql("PRAGMA foreign_keys=OFF")
    for name, table in Base.metadata.tables.items():
        rows = [dict(row) for row in read.execute(table.select()).mappings()]
        write.execute(table.delete())
        if rows:
            write.execute(table.insert(), rows)
        print(name, len(rows))
    write.commit()
