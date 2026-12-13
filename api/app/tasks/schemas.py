from typing import Literal

from pydantic import BaseModel, field_validator

from app.core import clock
from app.core.responses import ApiError
from app.tasks.models import Task


def _require_non_blank(value: str) -> str:
    stripped = value.strip()
    if not stripped:
        raise ApiError(400, "invalid request")
    return stripped


class TaskCreate(BaseModel):
    order_id: str
    location: str
    priority: Literal["URGENT", "NORMAL"]

    @field_validator("order_id", "location")
    @classmethod
    def validate_non_blank(cls, v: str) -> str:
        return _require_non_blank(v)


class WorkerIn(BaseModel):
    worker_id: str

    @field_validator("worker_id")
    @classmethod
    def validate_worker_id(cls, v: str) -> str:
        return _require_non_blank(v)


class FailIn(BaseModel):
    worker_id: str
    reason: str | None = None

    @field_validator("worker_id")
    @classmethod
    def validate_worker_id(cls, v: str) -> str:
        return _require_non_blank(v)


def serialize_task(task: Task) -> dict:
    return {
        "task_id": task.task_id,
        "order_id": task.order_id,
        "location": task.location,
        "priority": task.priority,
        "status": task.status,
        "attempts": task.attempts,
        "claimed_by": task.claimed_by,
        "lease_expires_at": clock.iso(task.lease_expires_at) if task.lease_expires_at else None,
        "created_at": clock.iso(task.created_at),
        "available_at": clock.iso(task.available_at),
    }
