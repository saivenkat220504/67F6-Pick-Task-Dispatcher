from pydantic import BaseModel, field_validator

from app.core.responses import ApiError


class AssistantQueryIn(BaseModel):
    prompt: str

    @field_validator("prompt")
    @classmethod
    def validate_prompt(cls, v: str) -> str:
        stripped = v.strip()
        if not stripped:
            raise ApiError(400, "invalid request")
        return stripped
