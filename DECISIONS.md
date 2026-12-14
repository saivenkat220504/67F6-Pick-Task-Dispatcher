# Design Decisions

## Core Decisions

| # | Situation | Decision | Why |
| --- | --- | --- | --- |
| 1 | Same task reported as `DONE` twice | Reject the second completion request (`409`). | Prevents double-counting completed picks and surfaces duplicate/stale scanner retries immediately instead of silently succeeding. |
| 2 | Heartbeat arrives at the exact second of claim expiry (`now == lease_expires_at`) | Accept the heartbeat and extend the lease by 1 minute from `now`. | Avoids penalizing an active picker for sub-second network jitter right on the boundary; a lease only expires once `now > lease_expires_at`. |
| 3 | Identical task-creation requests (same `order_id`, `location`, and `priority`) | Reject duplicates (`400 DUPLICATE_TASK`) enforced by a unique DB constraint (`uq_tasks_order_location_priority`). | Stops order-system retries from putting the same item on the floor twice and causing double picks. |
| 4 | Supervisor requeues a `NEEDS_SUPERVISOR` task with a clean slate | Reset `attempts = 0`, clear claim fields, set `available_at = now`, and **preserve the original `created_at`**. | A customer order that already waited through 4 shelf failures shouldn't be pushed to the back of the FIFO queue once the shelf is restocked. |
| 5 | Invalid or nonsensical requests & invalid state transitions | Strictly reject with `400` (malformed input) or `409` (invalid state/ownership transition) and a short error code. | Guarantees state-machine integrity so no scanner or supervisor action can corrupt an active claim or completed order. |

## Invalid State Transitions Breakdown (Decision 5)

| Action | Why It's Rejected | Status |
| --- | --- | --- |
| Picker tries to complete a `QUEUED` task | Nobody has claimed the task. | `409` |
| Anil tries to complete a task claimed by Bina | Anil doesn't own the claim (`NOT_YOUR_TASK`). | `409` |
| Picker sends a heartbeat for a `DONE` task | The task is already completed. | `409` |
| Picker reports failure for a `DONE` task | A completed task cannot fail again. | `409` |
| Supervisor tries to requeue an already `QUEUED` task | The task is already in the queue. | `409` |
| Scanner requests a task when the queue is empty | No eligible `QUEUED` tasks are available (`no_tasks_available`). | `204` |
