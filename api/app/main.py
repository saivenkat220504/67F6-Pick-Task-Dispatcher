from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.assistant.router import router as assistant_router
from app.core.config import settings
from app.core.responses import install_error_handlers, ok
from app.core.test_controls import router as test_router
from app.example.router import router as example_router
from app.tasks import models as _task_models  # noqa: F401
from app.tasks.router import router as tasks_router

app = FastAPI(title="API", version="1")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
install_error_handlers(app)

api = APIRouter(prefix="/api/v1")


@api.get("/healthz")
def healthz():
    return ok({"status": "ok", "canary": settings.canary})


api.include_router(example_router)
api.include_router(tasks_router)
api.include_router(assistant_router)

if settings.test_mode:
    api.include_router(test_router)

app.include_router(api)
