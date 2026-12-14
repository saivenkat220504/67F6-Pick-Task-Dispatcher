from datetime import datetime, timedelta
import uuid

from sqlalchemy import case, select, text, update
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from app.core import clock
from app.core.responses import ApiError
from app.tasks.models import Task
from app.tasks.schemas import TaskCreate


def _is_mysql(db: Session) -> bool:
    return db.bind is not None and db.bind.dialect.name == "mysql"


def release_expired_claims(db: Session, now: datetime) -> None:
    """Release all claimed tasks whose lease_expires_at < now back to QUEUED."""
    has_expired = db.scalars(
        select(Task.task_id)
        .where(Task.status == "CLAIMED", Task.lease_expires_at < now)
        .limit(1)
    ).first()
    if has_expired is None:
        return

    if _is_mysql(db):
        lock_conn = db.get_bind().connect()
        try:
            lock_conn.execute(text("SELECT GET_LOCK('kartly_release_expired', 5)"))
            db.execute(
                update(Task)
                .where(Task.status == "CLAIMED", Task.lease_expires_at < now)
                .values(status="QUEUED", claimed_by=None, lease_expires_at=None)
            )
            db.commit()
        finally:
            try:
                lock_conn.execute(text("SELECT RELEASE_LOCK('kartly_release_expired')"))
            finally:
                lock_conn.close()
    else:
        db.execute(
            update(Task)
            .where(Task.status == "CLAIMED", Task.lease_expires_at < now)
            .values(status="QUEUED", claimed_by=None, lease_expires_at=None)
        )
        db.commit()


def create_task(db: Session, payload: TaskCreate) -> Task:
    order_id = payload.order_id.strip()
    location = payload.location.strip()
    if not order_id or not location:
        raise ApiError(400, "invalid request")

    now = clock.now()
    task = Task(
        task_id=str(uuid.uuid4()),
        order_id=order_id,
        location=location,
        priority=payload.priority,
        status="QUEUED",
        attempts=0,
        claimed_by=None,
        lease_expires_at=None,
        created_at=now,
        available_at=now,
    )
    db.add(task)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise ApiError(400, "DUPLICATE_TASK")
    db.refresh(task)
    return task


def list_tasks(db: Session, status: str | None = None, worker_id: str | None = None) -> list[Task]:
    now = clock.now()
    release_expired_claims(db, now)
    db.commit()

    stmt = select(Task)
    if status is not None:
        stmt = stmt.where(Task.status == status)
    if worker_id is not None:
        stmt = stmt.where(Task.claimed_by == worker_id)
    stmt = stmt.order_by(Task.created_at.asc(), Task.task_id.asc())
    return list(db.scalars(stmt).all())


def get_task(db: Session, task_id: str) -> Task:
    now = clock.now()
    release_expired_claims(db, now)
    db.commit()

    task = db.get(Task, task_id)
    if not task:
        raise ApiError(404, "TASK_NOT_FOUND")
    return task


def claim_task(db: Session, worker_id: str) -> Task | None:
    worker_id = worker_id.strip()
    if not worker_id:
        raise ApiError(400, "invalid request")

    mysql = _is_mysql(db)
    lock_name = f"worker:{worker_id}"
    lock_conn = db.get_bind().connect() if mysql else None
    if lock_conn is not None:
        got_lock = lock_conn.execute(
            text("SELECT GET_LOCK(:lock_name, 10)"),
            {"lock_name": lock_name},
        ).scalar()
        if got_lock != 1:
            lock_conn.close()
            raise ApiError(409, "WORKER_BUSY")

    try:
        for attempt in range(10):
            try:
                now = clock.now()
                release_expired_claims(db, now)

                active_claim = db.scalars(
                    select(Task)
                    .where(
                        Task.status == "CLAIMED",
                        Task.claimed_by == worker_id,
                        Task.lease_expires_at >= now,
                    )
                    .limit(1)
                ).first()
                if active_claim is not None:
                    db.commit()
                    raise ApiError(409, "WORKER_BUSY")

                stmt = (
                    select(Task)
                    .where(Task.status == "QUEUED", Task.available_at <= now)
                    .order_by(Task.priority.desc(), Task.created_at.asc(), Task.task_id.asc())
                    .limit(1)
                )
                if mysql:
                    stmt = stmt.with_for_update()

                task = db.scalars(stmt).first()
                if task is None:
                    db.commit()
                    return None

                task.status = "CLAIMED"
                task.claimed_by = worker_id
                task.lease_expires_at = now + timedelta(minutes=1)
                db.commit()
                db.refresh(task)
                return task
            except OperationalError as exc:
                db.rollback()
                is_deadlock = getattr(exc.orig, "args", (None,))[0] == 1213
                if is_deadlock and attempt < 9:
                    continue
                raise
    finally:
        if lock_conn is not None:
            try:
                lock_conn.execute(text("SELECT RELEASE_LOCK(:lock_name)"), {"lock_name": lock_name})
            finally:
                lock_conn.close()


def _get_task_for_update(db: Session, task_id: str) -> Task:
    stmt = select(Task).where(Task.task_id == task_id)
    if _is_mysql(db):
        stmt = stmt.with_for_update()
    task = db.scalars(stmt).first()
    if task is None:
        raise ApiError(404, "TASK_NOT_FOUND")
    return task


def heartbeat_task(db: Session, task_id: str, worker_id: str) -> Task:
    now = clock.now()
    task = _get_task_for_update(db, task_id)

    if task.status == "CLAIMED" and task.lease_expires_at is not None and task.lease_expires_at < now:
        task.status = "QUEUED"
        task.claimed_by = None
        task.lease_expires_at = None
        db.commit()
        raise ApiError(409, "CLAIM_EXPIRED")

    if task.status != "CLAIMED":
        raise ApiError(409, "invalid request")
    if task.claimed_by != worker_id:
        raise ApiError(409, "NOT_YOUR_TASK")

    task.lease_expires_at = now + timedelta(minutes=1)
    db.commit()
    db.refresh(task)
    return task


def complete_task(db: Session, task_id: str, worker_id: str) -> Task:
    now = clock.now()
    task = _get_task_for_update(db, task_id)

    if task.status == "CLAIMED" and task.lease_expires_at is not None and task.lease_expires_at < now:
        task.status = "QUEUED"
        task.claimed_by = None
        task.lease_expires_at = None
        db.commit()
        raise ApiError(409, "CLAIM_EXPIRED")

    if task.status == "DONE":
        raise ApiError(409, "ALREADY_DONE")
    if task.status != "CLAIMED":
        raise ApiError(409, "invalid request")
    if task.claimed_by != worker_id:
        raise ApiError(409, "NOT_YOUR_TASK")

    task.status = "DONE"
    task.claimed_by = worker_id
    task.lease_expires_at = None
    db.commit()
    db.refresh(task)
    return task


def fail_task(db: Session, task_id: str, worker_id: str, reason: str | None) -> Task:
    now = clock.now()
    task = _get_task_for_update(db, task_id)

    if task.status == "CLAIMED" and task.lease_expires_at is not None and task.lease_expires_at < now:
        task.status = "QUEUED"
        task.claimed_by = None
        task.lease_expires_at = None
        db.commit()
        raise ApiError(409, "CLAIM_EXPIRED")

    if task.status != "CLAIMED":
        raise ApiError(409, "invalid request")
    if task.claimed_by != worker_id:
        raise ApiError(409, "NOT_YOUR_TASK")

    task.attempts += 1
    task.last_failure_reason = reason
    task.last_failed_by = worker_id
    task.claimed_by = None
    task.lease_expires_at = None

    if task.attempts >= 4:
        task.status = "NEEDS_SUPERVISOR"
    else:
        task.status = "QUEUED"
        task.available_at = now + timedelta(seconds=60 * task.attempts)

    db.commit()
    db.refresh(task)
    return task


def requeue_task(db: Session, task_id: str) -> Task:
    now = clock.now()
    task = _get_task_for_update(db, task_id)

    if task.status != "NEEDS_SUPERVISOR":
        raise ApiError(409, "invalid request")

    task.status = "QUEUED"
    task.attempts = 0
    task.claimed_by = None
    task.lease_expires_at = None
    task.last_failure_reason = None
    task.available_at = now
    db.commit()
    db.refresh(task)
    return task
