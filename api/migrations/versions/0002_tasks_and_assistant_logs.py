"""tasks and assistant_logs tables

Revision ID: 0002
Revises: 0001
"""
from alembic import op
import sqlalchemy as sa

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "tasks",
        sa.Column("task_id", sa.String(36), primary_key=True),
        sa.Column("order_id", sa.String(120), nullable=False),
        sa.Column("location", sa.String(120), nullable=False),
        sa.Column("priority", sa.String(16), nullable=False),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column("attempts", sa.Integer, nullable=False, server_default="0"),
        sa.Column("claimed_by", sa.String(120), nullable=True),
        sa.Column("lease_expires_at", sa.DateTime, nullable=True),
        sa.Column("created_at", sa.DateTime, nullable=False),
        sa.Column("available_at", sa.DateTime, nullable=False),
        sa.Column("last_failure_reason", sa.String(500), nullable=True),
        sa.UniqueConstraint("order_id", "location", "priority", name="uq_tasks_order_location_priority"),
    )
    op.create_index("ix_tasks_dispatch", "tasks", ["status", "priority", "available_at", "created_at"])
    op.create_index("ix_tasks_claimed_by", "tasks", ["claimed_by"])

    op.create_table(
        "assistant_logs",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("prompt", sa.Text, nullable=False),
        sa.Column("proposal_summary", sa.Text, nullable=False),
        sa.Column("proposed_action_json", sa.Text, nullable=True),
        sa.Column("status", sa.String(32), nullable=False, server_default="PROPOSED"),
        sa.Column("created_at", sa.DateTime, nullable=False),
        sa.Column("confirmed_at", sa.DateTime, nullable=True),
    )


def downgrade() -> None:
    op.drop_table("assistant_logs")
    op.drop_index("ix_tasks_claimed_by", table_name="tasks")
    op.drop_index("ix_tasks_dispatch", table_name="tasks")
    op.drop_table("tasks")
