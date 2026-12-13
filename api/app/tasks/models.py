from datetime import datetime

from sqlalchemy import DateTime, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base


class Task(Base):
    """Pick task queued for worker dispatch and lease-based execution."""

    __tablename__ = "tasks"
    __table_args__ = (
        UniqueConstraint("order_id", "location", "priority", name="uq_tasks_order_location_priority"),
        Index("ix_tasks_dispatch", "status", "priority", "available_at", "created_at"),
        Index("ix_tasks_status_lease", "status", "lease_expires_at"),
        Index("ix_tasks_claimed_by", "claimed_by"),
    )

    task_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    order_id: Mapped[str] = mapped_column(String(120), nullable=False)
    location: Mapped[str] = mapped_column(String(120), nullable=False)
    priority: Mapped[str] = mapped_column(String(16), nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    claimed_by: Mapped[str | None] = mapped_column(String(120), nullable=True)
    lease_expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    available_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    last_failure_reason: Mapped[str | None] = mapped_column(String(500), nullable=True)
    last_failed_by: Mapped[str | None] = mapped_column(String(120), nullable=True)


class AssistantLog(Base):
    """Audit log for AI assistant proposals and their confirmation status."""

    __tablename__ = "assistant_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    prompt: Mapped[str] = mapped_column(Text, nullable=False)
    proposal_summary: Mapped[str] = mapped_column(Text, nullable=False)
    proposed_action_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="PROPOSED")
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
