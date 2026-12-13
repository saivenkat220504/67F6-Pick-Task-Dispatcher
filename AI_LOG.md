# AI Usage Log

## AI Tools Used & For What
- **Gemini**: Used as a design rubber duck to sanity-check MySQL locking strategies (`GET_LOCK` + `FOR UPDATE`), review `contract.json` edge cases, and generate the initial architecture diagram (`docs/architecture.png`).
- **Antigravity (IDE Agent)**: Used to accelerate repetitive boilerplate—scaffolding SQLAlchemy models, Alembic migrations, Redux Toolkit slices, and `pytest` / load-test cases.

## What I Kept
- The Pydantic schema and Redux Toolkit slice boilerplate, which saved time on wiring up CRUD endpoints.
- The core structure of the concurrent stress-test script (`api/tests/load_test_report.py`), which I tuned to hammer mass lease expiries and duplicate-claim races.

## What I Threw Away
- **Over-engineered / cluttered UI**: Rejected the AI's initial single-page dashboard layout (which cramped the task table and mixed scanner controls with supervisor monitoring) and split the frontend into dedicated views (`Dashboard`, `Scanners`, `Supervisor`, `Shift Assistant`, `Testing`).
- **Naive expiry release**: Threw away the initial unserialized `release_expired_claims` update after my Thundering Herd load test hit InnoDB deadlocks (`1213`) under 30 concurrent claims, replacing it with a fast pre-check, advisory lock, and deadlock retry loop.

## Where I Disagreed With the AI (and Why)
- **Clearing `claimed_by` on `DONE` tasks**: The AI initially cleared `claimed_by = None` when a task was completed so the picker wouldn't be blocked from claiming their next task. I overruled this because wiping `claimed_by` breaks auditability—supervisors and the Shift Assistant need to know who actually completed an order. Instead, I preserved `claimed_by` on `DONE` tasks and scoped the active-claim check strictly to `status == 'CLAIMED' AND lease_expires_at >= now`.
