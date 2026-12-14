from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.responses import ok
from app.tasks import service
from app.tasks.schemas import FailIn, TaskCreate, WorkerIn, serialize_task

router = APIRouter(prefix="/tasks", tags=["tasks"])


@router.post("", status_code=201)
def create_task(body: TaskCreate, db: Session = Depends(get_db)):
    task = service.create_task(db, body)
    return ok(serialize_task(task), 201)


@router.get("")
def list_tasks(
    status: str | None = Query(default=None),
    worker_id: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    tasks = service.list_tasks(db, status=status, worker_id=worker_id)
    return ok([serialize_task(t) for t in tasks], 200)


@router.post("/claim")
def claim_task(body: WorkerIn, db: Session = Depends(get_db)):
    task = service.claim_task(db, body.worker_id)
    if task is None:
        return Response(status_code=204, headers={"X-Message": "no_tasks_available"})
    return ok(serialize_task(task), 200)


@router.get("/{task_id}")
def get_task(task_id: str, db: Session = Depends(get_db)):
    task = service.get_task(db, task_id)
    return ok(serialize_task(task), 200)


@router.post("/{task_id}/heartbeat")
def heartbeat_task(task_id: str, body: WorkerIn, db: Session = Depends(get_db)):
    task = service.heartbeat_task(db, task_id, body.worker_id)
    return ok(serialize_task(task), 200)


@router.post("/{task_id}/complete")
def complete_task(task_id: str, body: WorkerIn, db: Session = Depends(get_db)):
    task = service.complete_task(db, task_id, body.worker_id)
    return ok(serialize_task(task), 200)


@router.post("/{task_id}/fail")
def fail_task(task_id: str, body: FailIn, db: Session = Depends(get_db)):
    task = service.fail_task(db, task_id, body.worker_id, body.reason)
    return ok(serialize_task(task), 200)


@router.post("/{task_id}/requeue")
def requeue_task(task_id: str, db: Session = Depends(get_db)):
    task = service.requeue_task(db, task_id)
    return ok(serialize_task(task), 200)
