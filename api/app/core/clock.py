"""
Current time for the service.

now() returns the time set through POST /api/v1/_test/clock if one has been set
(TEST_MODE=1 only), otherwise the current UTC time. Times are UTC without tzinfo,
which is how MySQL DATETIME stores them. iso() formats a time for a response.
"""
import threading
from datetime import datetime, timezone

_lock = threading.Lock()
_frozen: datetime | None = None


def now() -> datetime:
    with _lock:
        if _frozen is not None:
            return _frozen
    return datetime.now(timezone.utc).replace(tzinfo=None)


def set_now(value: datetime | None) -> None:
    global _frozen
    if value is not None and value.tzinfo is not None:
        value = value.astimezone(timezone.utc).replace(tzinfo=None)
    with _lock:
        _frozen = value


def iso(value: datetime) -> str:
    return value.replace(microsecond=0).isoformat() + "Z"
