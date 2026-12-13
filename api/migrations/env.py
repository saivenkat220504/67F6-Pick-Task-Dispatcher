"""Alembic environment: database URL from app settings, models from Base.

New migration after changing models:
    alembic revision --autogenerate -m "describe the change"
"""
from alembic import context

from app.core.config import settings
from app.core.db import Base, engine
from app.example import models as _example_models  # noqa: F401
from app.tasks import models as _task_models  # noqa: F401

target_metadata = Base.metadata


def run() -> None:
    with engine.connect() as conn:
        context.configure(connection=conn, target_metadata=target_metadata, compare_type=True)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    context.configure(url=settings.sqlalchemy_url, target_metadata=target_metadata, literal_binds=True)
    with context.begin_transaction():
        context.run_migrations()
else:
    run()
