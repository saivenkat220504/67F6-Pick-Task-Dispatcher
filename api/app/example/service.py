"""Example module (notes): service functions."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core import clock
from app.core.responses import ApiError
from app.example.models import ExampleNote


def to_dict(n: ExampleNote) -> dict:
    return {"id": n.id, "title": n.title, "created_at": clock.iso(n.created_at)}


def create_note(db: Session, title: str) -> dict:
    if title.strip().lower() == "forbidden":
        raise ApiError(409, "TITLE_NOT_ALLOWED")
    note = ExampleNote(title=title.strip(), created_at=clock.now())
    db.add(note)
    db.commit()
    return to_dict(note)


def list_notes(db: Session) -> list[dict]:
    return [to_dict(n) for n in db.scalars(select(ExampleNote).order_by(ExampleNote.id))]


def get_note(db: Session, note_id: int) -> dict:
    note = db.get(ExampleNote, note_id)
    if not note:
        raise ApiError(404, "NOTE_NOT_FOUND")
    return to_dict(note)
