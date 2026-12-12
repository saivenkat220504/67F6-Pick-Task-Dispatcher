"""Endpoints for automated tests. Mounted only when TEST_MODE=1."""
from datetime import datetime

from fastapi import APIRouter, Response
from pydantic import BaseModel

from app.core import clock
from app.core.db import wipe_all_tables

router = APIRouter(prefix="/_test", tags=["test controls"])


class ClockIn(BaseModel):
    now: datetime


@router.post("/reset", status_code=204)
def reset() -> Response:
    wipe_all_tables()
    clock.set_now(None)
    return Response(status_code=204)


@router.post("/clock", status_code=204)
def set_clock(body: ClockIn) -> Response:
    clock.set_now(body.now)
    return Response(status_code=204)
