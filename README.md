# DeepFabric <> VNR | December 2026 Build | Starter repository

A FastAPI + MySQL API and a React + TypeScript + Redux web app, wired together with Docker Compose.

## Layout

| Path | Contents |
| --- | --- |
| `api/` | FastAPI, SQLAlchemy and Alembic on MySQL. See `api/README.md`. |
| `web/` | React, TypeScript and Redux Toolkit on Vite. See `web/README.md`. |
| `tests/public/` | Smoke tests for the running stack. |
| `docker-compose.yml` | MySQL, the API on port 8080 and the web app on port 3000. |

## Running

```
docker compose up --build
```

- Web app: http://localhost:3000
- API health: http://localhost:8080/api/v1/healthz
- API docs: http://localhost:8080/docs

## Tests

```
docker compose up --build -d
pip install -r tests/requirements.txt
pytest tests/public -q
```

To also check that every route in an OpenAPI file exists in the API:

```
CONTRACT=path/to/contract.json pytest tests/public -q
```

API unit tests run on SQLite, without Docker:

```
cd api
pip install -r requirements.txt
pytest -q
```
