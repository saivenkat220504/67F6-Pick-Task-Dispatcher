from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.assistant import service
from app.assistant.schemas import AssistantQueryIn
from app.core.db import get_db
from app.core.responses import ok

router = APIRouter(prefix="/assistant", tags=["assistant"])


@router.post("/query")
def query_assistant(body: AssistantQueryIn, db: Session = Depends(get_db)):
    data = service.query_assistant(db, body.prompt)
    return ok(data, 200)


@router.post("/logs/{log_id}/confirm")
def confirm_log(log_id: int, db: Session = Depends(get_db)):
    data = service.confirm_assistant_log(db, log_id)
    return ok(data, 200)


@router.get("/logs")
def list_logs(db: Session = Depends(get_db)):
    data = service.list_assistant_logs(db)
    return ok(data, 200)
