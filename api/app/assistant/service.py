import json
import re

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core import clock
from app.core.responses import ApiError
from app.tasks.models import AssistantLog, Task
from app.tasks.service import release_expired_claims, requeue_task


def _serialize_log(log: AssistantLog) -> dict:
    proposed_action = json.loads(log.proposed_action_json) if log.proposed_action_json else {"action_type": "NONE"}
    return {
        "log_id": log.id,
        "prompt": log.prompt,
        "proposal_summary": log.proposal_summary,
        "proposed_action": proposed_action,
        "status": log.status,
        "created_at": clock.iso(log.created_at),
        "confirmed_at": clock.iso(log.confirmed_at) if log.confirmed_at else None,
    }


def _handle_work_status_query(db: Session, prompt_lower: str) -> tuple[str, dict] | None:
    m = re.search(r"work\s+status\s+(?:of|for)\s+([a-zA-Z0-9_-]+)", prompt_lower)
    if not m:
        return None
    worker = m.group(1).lower()
    tasks_done = (
        db.scalar(
            select(func.count())
            .select_from(Task)
            .where(Task.status == "DONE", func.lower(Task.claimed_by) == worker)
        )
        or 0
    )
    tasks_in_progress = (
        db.scalar(
            select(func.count())
            .select_from(Task)
            .where(Task.status == "CLAIMED", func.lower(Task.claimed_by) == worker)
        )
        or 0
    )
    tasks_failed = (
        db.scalar(
            select(func.count())
            .select_from(Task)
            .where(func.lower(Task.last_failed_by) == worker)
        )
        or 0
    )
    summary = (
        f"{worker} work status is:\n"
        f"  tasks done: {tasks_done}\n"
        f"  tasks in-progress: {tasks_in_progress}\n"
        f"  tasks failed: {tasks_failed}"
    )
    return summary, {"action_type": "NONE"}


def _handle_worker_query(db: Session, prompt_lower: str) -> tuple[str, dict] | None:
    if "worker" not in prompt_lower and "stuck" not in prompt_lower and "claimed" not in prompt_lower:
        return None

    claimed_tasks = list(
        db.scalars(
            select(Task)
            .where(Task.status == "CLAIMED")
            .order_by(Task.created_at.asc(), Task.task_id.asc())
        ).all()
    )
    # Match any claimed_by mentioned in prompt
    matched = [t for t in claimed_tasks if t.claimed_by and t.claimed_by.lower() in prompt_lower]
    if matched:
        worker_name = matched[0].claimed_by
        orders = ", ".join(f"{t.order_id} ({t.location})" for t in matched)
        return (
            f"Worker {worker_name} currently holds {len(matched)} claimed task(s): {orders}.",
            {"action_type": "NONE"},
        )

    # Check if prompt mentions a specific worker token (e.g., "stuck with w2" or "worker w2")
    m = re.search(r"(?:with|worker)\s+([a-zA-Z0-9_-]+)", prompt_lower)
    if m:
        target_worker = m.group(1)
        return (
            f"Worker {target_worker} has no active claimed tasks.",
            {"action_type": "NONE"},
        )
    return None


def _handle_requeue_query(db: Session, prompt_lower: str) -> tuple[str, dict] | None:
    if "requeue" not in prompt_lower and "reque" not in prompt_lower:
        return None

    sup_tasks = list(
        db.scalars(
            select(Task)
            .where(Task.status == "NEEDS_SUPERVISOR")
            .order_by(Task.created_at.asc(), Task.task_id.asc())
        ).all()
    )
    if not sup_tasks:
        return (
            "There are currently no tasks in NEEDS_SUPERVISOR status to requeue.",
            {"action_type": "NONE"},
        )

    # Try matching keywords against order_id, location, or last_failure_reason
    tokens = [w for w in re.findall(r"[a-zA-Z0-9_-]+", prompt_lower) if w not in {"requeue", "all", "tasks", "task", "the", "with", "for", "that", "failed", "supervisor", "please"}]
    matched = []
    for t in sup_tasks:
        haystack = " ".join(
            part for part in (t.order_id, t.location, t.last_failure_reason or "")
        ).lower()
        if any(tok in haystack for tok in tokens):
            matched.append(t)

    targets = matched if matched else sup_tasks
    target_ids = [t.task_id for t in targets]
    orders = ", ".join(f"{t.order_id} ({t.location})" for t in targets)
    summary = f"Proposed requeue of {len(targets)} NEEDS_SUPERVISOR task(s): {orders}."
    return (
        summary,
        {"action_type": "REQUEUE_TASKS", "target_task_ids": target_ids},
    )


def _handle_status_summary(db: Session) -> tuple[str, dict]:
    rows = db.execute(select(Task.status, func.count()).group_by(Task.status)).all()
    counts = {status: count for status, count in rows}
    summary = (
        f"Queue status: QUEUED={counts.get('QUEUED', 0)}, "
        f"CLAIMED={counts.get('CLAIMED', 0)}, "
        f"DONE={counts.get('DONE', 0)}, "
        f"NEEDS_SUPERVISOR={counts.get('NEEDS_SUPERVISOR', 0)}."
    )
    return summary, {"action_type": "NONE"}


def query_assistant(db: Session, prompt: str) -> dict:
    now = clock.now()
    release_expired_claims(db, now)
    db.commit()

    prompt_lower = prompt.lower()
    result = (
        _handle_work_status_query(db, prompt_lower)
        or _handle_requeue_query(db, prompt_lower)
        or _handle_worker_query(db, prompt_lower)
        or _handle_status_summary(db)
    )
    proposal_summary, proposed_action = result

    log = AssistantLog(
        prompt=prompt,
        proposal_summary=proposal_summary,
        proposed_action_json=json.dumps(proposed_action),
        status="PROPOSED",
        created_at=now,
        confirmed_at=None,
    )
    db.add(log)
    db.commit()
    db.refresh(log)
    return _serialize_log(log)


def confirm_assistant_log(db: Session, log_id: int) -> dict:
    log = db.get(AssistantLog, log_id)
    if log is None:
        raise ApiError(404, "LOG_NOT_FOUND")
    if log.status != "PROPOSED":
        raise ApiError(409, "invalid request")

    proposed_action = json.loads(log.proposed_action_json) if log.proposed_action_json else {"action_type": "NONE"}
    requeued_ids: list[str] = []

    if proposed_action.get("action_type") == "REQUEUE_TASKS":
        for tid in proposed_action.get("target_task_ids", []):
            try:
                requeue_task(db, tid)
                requeued_ids.append(tid)
            except ApiError:
                db.rollback()

    now = clock.now()
    log.status = "CONFIRMED"
    log.confirmed_at = now
    db.commit()
    db.refresh(log)

    return {
        "log_id": log.id,
        "status": log.status,
        "executed_count": len(requeued_ids),
        "requeued_task_ids": requeued_ids,
        "confirmed_at": clock.iso(log.confirmed_at),
        "message": "Yes, I have completed requeuing.",
    }


def list_assistant_logs(db: Session, limit: int = 20) -> list[dict]:
    logs = list(
        db.scalars(
            select(AssistantLog).order_by(AssistantLog.id.desc()).limit(limit)
        ).all()
    )
    return [_serialize_log(log) for log in logs]
