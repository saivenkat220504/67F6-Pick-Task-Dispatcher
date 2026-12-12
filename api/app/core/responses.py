"""
Response helpers.

ok(data, status)        -> {"data": ..., "statusCode": status, "message": "SUCCESS"}
raise ApiError(s, code) -> {"statusCode": s, "message": code}
Validation errors, unknown routes and unhandled exceptions use the error shape too.
"""
from typing import Any

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException


class ApiError(Exception):
    def __init__(self, status: int, code: str):
        self.status = status
        self.code = code


def ok(data: Any = None, status: int = 200) -> JSONResponse:
    return JSONResponse({"data": jsonable_encoder(data), "statusCode": status, "message": "SUCCESS"}, status_code=status)


def _err(status: int, code: str) -> JSONResponse:
    return JSONResponse({"statusCode": status, "message": code}, status_code=status)


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(_: Request, e: ApiError):
        return _err(e.status, e.code)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, e: RequestValidationError):
        return _err(400, "VALIDATION_ERROR")

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, e: StarletteHTTPException):
        codes = {404: "NOT_FOUND", 405: "METHOD_NOT_ALLOWED"}
        return _err(e.status_code, codes.get(e.status_code, "HTTP_ERROR"))

    @app.exception_handler(Exception)
    async def _unexpected(_: Request, e: Exception):
        return _err(500, "INTERNAL_ERROR")
