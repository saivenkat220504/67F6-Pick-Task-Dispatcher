# API (FastAPI + MySQL)

```
app/
  main.py                 app, /api/v1 router, /healthz
  core/config.py          settings from environment variables
  core/clock.py           current time (settable in TEST_MODE)
  core/db.py              SQLAlchemy engine, Base, sessions, table wipe
  core/responses.py       ok(...) and ApiError(...)
  core/test_controls.py   POST /_test/reset and /_test/clock (TEST_MODE=1 only)
  example/                example module (notes)
migrations/               Alembic; applied on container start
tests/                    unit tests on SQLite
```

Adding a module: create its models, schemas, service and router, import its models in
`migrations/env.py`, run `alembic revision --autogenerate -m "..."`, and include its
router in `app/main.py`.

Running without Docker, with a MySQL server available:

```
alembic upgrade head
TEST_MODE=1 uvicorn app.main:app --port 8080 --reload
```
