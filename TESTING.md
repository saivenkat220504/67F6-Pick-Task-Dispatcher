# Testing Guide

## 1. Automated Unit & Integration Tests (`api/tests/test_dispatcher.py`)

Run all 16 tests inside the `api` container:
```bash
docker compose exec -T api pytest -v
```
**Result:** 16/16 passing.

### Dispatch Rules Covered
- **Priority & FIFO ordering**: `URGENT` tasks always claim before `NORMAL` tasks; within each priority, oldest `created_at` claims first.
- **1-minute claim lease & boundary heartbeat**: `heartbeat` extends `lease_expires_at` by 1 minute (including at the exact boundary `now == lease_expires_at`); expired claims (`now > lease_expires_at`) release back to `QUEUED` with `attempts == 0` and original `created_at` preserved.
- **One task per worker & ownership guards**: Active workers receive `409 WORKER_BUSY` on `claim`; `heartbeat`, `complete`, and `fail` reject wrong state or non-owning workers (`409 NOT_YOUR_TASK` / `CLAIM_EXPIRED` / `ALREADY_DONE`).
- **Linear failure backoff & supervisor escalation**: Failures schedule `60s`, `120s`, and `180s` backoffs; the 4th failure moves the task to `NEEDS_SUPERVISOR`; `requeue` resets `attempts = 0` and preserves original `created_at`.
- **Duplicate creation & invalid requeue**: Duplicate `(order_id, location, priority)` returns `400 DUPLICATE_TASK`; requeuing `QUEUED`/`CLAIMED`/`DONE` tasks returns `409`.
- **Deterministic test controls**: Uses `POST /api/v1/_test/clock` and `POST /api/v1/_test/reset`.

---

## 2. Concurrency & Load Test Suite (`api/tests/load_test_report.py`)

Run the 6-scenario concurrent stress suite against the live Dockerized API:
```bash
docker compose exec -T api python tests/load_test_report.py
```

| Scenario | Status | HTTP Codes | Latency |
| --- | --- | --- | --- |
| 1. Shift-Start Rush (40 creates + 50 claims) | **PASS** | `{201: 40, 200: 40, 204: 10}` | `p50=1135.9ms p95=1976.2ms max=1992.1ms` |
| 2. Same-Worker Double-Tap (15 concurrent claims) | **PASS** | `{409: 14, 200: 1}` | `p50=161.6ms p95=220.1ms max=220.1ms` |
| 3. Thundering Herd Expiry (20 stale + 30 fresh) | **PASS** | `{409: 20, 200: 20, 204: 10}` | `p50=610.1ms p95=877.3ms max=890.3ms` |
| 4. Same-Task Mutation Race (10x5 concurrent ops) | **PASS** | `{409: 37, 200: 13}` | `p50=62.9ms p95=313.8ms max=317.2ms` |
| 5. Duplicate Creation Race (15 identical creates) | **PASS** | `{201: 1, 400: 14}` | `p50=86.8ms p95=107.4ms max=107.4ms` |
| 6. Read/Write Contention (30 claims + 20 reads) | **PASS** | `{200: 50}` | `writes(p50=881.1ms) reads(p50=609.2ms)` |

All 6 scenarios pass with **0 HTTP 500s** and **0 double-assignments**.

---

## 3. Interactive Guardrail Testing UI (`http://localhost:3000/testing`)

The **Testing** tab provides live interactive cards to send requests directly to the backend and inspect the HTTP status and JSON response:
- **Invalid Complete Request Testing** (`POST /tasks/{task_id}/complete`)
- **Invalid Heartbeat Request Testing** (`POST /tasks/{task_id}/heartbeat`)
- **Invalid Fail Request Testing** (`POST /tasks/{task_id}/fail`)
- **Invalid Requeue Request Testing** (`POST /tasks/{task_id}/requeue`)
