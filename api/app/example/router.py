"""Example module (notes): HTTP routes."""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.responses import ok
from app.example import service
from app.example.schemas import NoteIn

router = APIRouter(prefix="/example/notes", tags=["example"])


@router.post("")
def create(body: NoteIn, db: Session = Depends(get_db)):
    return ok(service.create_note(db, body.title), 201)


@router.get("")
def list_all(db: Session = Depends(get_db)):
    return ok(service.list_notes(db))


@router.get("/{note_id}")
def get_one(note_id: int, db: Session = Depends(get_db)):
    return ok(service.get_note(db, note_id))
