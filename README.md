# Kartly — Pick Task Dispatcher

**[Project Demonstration Walkthrough Video](https://drive.google.com/file/d/1m0TXi7XYj1syn9SX1CepC7GShM8ipqQC/view?usp=sharing)**

![Kartly Pick Task Dispatcher Architecture](docs/architecture.png)

---

## How to Run It

### One-Command Startup
```bash
docker compose up --build
```
*(Use `docker compose down -v` for a clean database reset.)*

### Service URLs
- **Web UI**: http://localhost:3000 (Dashboard, Scanners, Supervisor, Shift Assistant, Testing)
- **API Base**: http://localhost:8080/api/v1
- **Healthcheck**: `GET http://localhost:8080/api/v1/healthz`

### Running Tests
See [TESTING.md](TESTING.md) for full details.
- **Unit & Integration Suite** (16/16 passing):
  ```bash
  docker compose exec -T api pytest -v
  ```
- **Concurrency & Load-Test Suite**:
  ```bash
  docker compose exec -T api python tests/load_test_report.py
  ```

### Testability & Mock AI
- `AI_PROVIDER=mock` is enabled by default in `docker-compose.yml`—the Shift Assistant works out of the box with no API key required.
- All timestamps, lease expirations, heartbeats, and failure backoffs use `app/core/clock.py` (`clock.now()`), making `POST /api/v1/_test/clock` and `POST /api/v1/_test/reset` fully deterministic.

---

## How Your Data Is Laid Out

All schema is managed via **Alembic migrations** (`0001` → `0004`) in **MySQL 8.0**:

### `tasks`
- `task_id` (`VARCHAR(36)`, PK, UUID4)
- `order_id` (`VARCHAR(120)`), `location` (`VARCHAR(120)`)
- `priority` (`URGENT` | `NORMAL`)
- `status` (`QUEUED` | `CLAIMED` | `DONE` | `NEEDS_SUPERVISOR`)
- `attempts` (`INT`, default `0`)
- `claimed_by` (`VARCHAR(120)`, nullable), `last_failed_by` (`VARCHAR(120)`, nullable), `last_failure_reason` (`VARCHAR(500)`, nullable)
- `lease_expires_at` (`DATETIME`, nullable), `created_at` (`DATETIME`), `available_at` (`DATETIME`)

**Key Constraints & Indexes:**
- `uq_tasks_order_location_priority` on `(order_id, location, priority)` — prevents duplicate task creation.
- `ix_tasks_dispatch` on `(status, priority, available_at, created_at)` — fast priority + FIFO claiming.
- `ix_tasks_status_lease` on `(status, lease_expires_at)` — fast expired-lease detection.
- `ix_tasks_claimed_by` on `(claimed_by)` — fast worker lookups.

### `assistant_logs`
- `id` (PK), `prompt`, `proposal_summary`, `proposed_action_json`, `status` (`PROPOSED` | `CONFIRMED` | `CANCELLED`), `created_at`, `confirmed_at`.

**Zero critical state lives in Python memory**—restarting the `api` container loses nothing.

---

## How We Make Sure No Task Ever Goes to Two Pickers at the Same Moment

1. **Per-Worker MySQL Advisory Lock** (`GET_LOCK(worker_id, 10)` on an isolated connection, released in `finally`): Prevents the same scanner double-tapping from claiming two tasks concurrently.
2. **Row-Level Locking** (`SELECT ... FOR UPDATE` ordered by `priority DESC, created_at ASC, task_id ASC` inside a single MySQL transaction): Ensures two competing scanners never claim the same `QUEUED` row.
3. **Serialized Mass-Expiry Release + Deadlock Retry**: `release_expired_claims` performs a fast read-only check first and, when expired rows exist, acquires `GET_LOCK('kartly_release_expired', 5)` before updating and committing; `claim_task` also retries up to 3 times on MySQL deadlock (`1213`) so burst traffic never returns `500`.
4. **Strict State-Machine Ownership Guards**: `heartbeat`, `complete`, and `fail` require `status == "CLAIMED"`, `lease_expires_at >= now`, and `claimed_by == worker_id`; `requeue` strictly requires `status == "NEEDS_SUPERVISOR"`.

### Load Test Results (`api/tests/load_test_report.py`)

| Scenario | Status | HTTP Codes | Latency |
| --- | --- | --- | --- |
| 1. Shift-Start Rush (40 creates + 50 claims) | **PASS** | `{201: 40, 200: 40, 204: 10}` | `p50=1135.9ms p95=1976.2ms max=1992.1ms` |
| 2. Same-Worker Double-Tap (15 concurrent claims) | **PASS** | `{409: 14, 200: 1}` | `p50=161.6ms p95=220.1ms max=220.1ms` |
| 3. Thundering Herd Expiry (20 stale + 30 fresh) | **PASS** | `{409: 20, 200: 20, 204: 10}` | `p50=610.1ms p95=877.3ms max=890.3ms` |
| 4. Same-Task Mutation Race (10x5 concurrent ops) | **PASS** | `{409: 37, 200: 13}` | `p50=62.9ms p95=313.8ms max=317.2ms` |
| 5. Duplicate Creation Race (15 identical creates) | **PASS** | `{201: 1, 400: 14}` | `p50=86.8ms p95=107.4ms max=107.4ms` |
| 6. Read/Write Contention (30 claims + 20 reads) | **PASS** | `{200: 50}` | `writes(p50=881.1ms) reads(p50=609.2ms)` |

---

## What I'd Do With More Time

- **Real-Time Push (WebSockets / SSE)**: Replace the 5-second dashboard polling with server-pushed task state updates.
- **Background Reaper & SLA Alerts**: Run a lightweight periodic reaper to surface aging `NORMAL` tasks before they breach warehouse SLA.
- **Observability**: Export Prometheus/OpenTelemetry metrics for claim latency, `WORKER_BUSY` rates, and shelf-failure hotspots by `location`.
- **Role-Based Auth**: Separate scanner tokens from supervisor credentials so only supervisors can `requeue` or confirm Shift Assistant actions.
- **Live LLM Tool-Calling**: Wire `AI_PROVIDER=openai` / `gemini` with structured tool-calling for richer natural-language warehouse queries.
