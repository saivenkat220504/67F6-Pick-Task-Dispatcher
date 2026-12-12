"""Fast unit tests: SQLite in a temp file, no Docker needed.  Run: pytest -q  (from api/)"""
import os
import tempfile

os.environ["DATABASE_URL"] = "sqlite:///" + os.path.join(tempfile.mkdtemp(), "test.db")
os.environ["TEST_MODE"] = "1"

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.core.db import Base, engine  # noqa: E402
from app.example import models as _example_models  # noqa: E402,F401
from app.main import app  # noqa: E402

Base.metadata.create_all(engine)


@pytest.fixture
def client():
    c = TestClient(app, raise_server_exceptions=False)
    assert c.post("/api/v1/_test/reset").status_code == 204
    return c
