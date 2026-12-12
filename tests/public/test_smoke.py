"""
Smoke tests for the running stack: the API answers in the expected response shapes,
the test controls work, and the web app is served.

    docker compose up --build -d
    pip install -r tests/requirements.txt
    pytest tests/public -q

To also check that every route in an OpenAPI file exists in the API:

    CONTRACT=path/to/contract.json pytest tests/public -q
"""
import json
import re
import os
import time

import httpx
import pytest

ROOT_URL = os.environ.get("BASE_URL", "http://localhost:8080")
BASE = os.environ.get("BASE_URL", "http://localhost:8080") + "/api/v1"


@pytest.fixture(scope="session", autouse=True)
def wait_for_api():
    for _ in range(90):
        try:
            if httpx.get(BASE + "/healthz", timeout=2).status_code == 200:
                return
        except httpx.HTTPError:
            pass
        time.sleep(2)
    pytest.fail("API did not answer GET /api/v1/healthz on port 8080 within 3 minutes")


def test_health_envelope():
    body = httpx.get(BASE + "/healthz").json()
    assert body["statusCode"] == 200 and body["message"] == "SUCCESS"
    assert body["data"]["status"] == "ok"


def test_canary_is_set():
    canary = httpx.get(BASE + "/healthz").json()["data"]["canary"]
    assert canary, "healthz returned no canary"
    if canary == "change-me":
        pytest.skip("canary in api/app/core/config.py is still the default 'change-me'")


def test_unknown_route_uses_error_envelope():
    r = httpx.get(BASE + "/this-route-does-not-exist")
    assert r.status_code == 404 and r.json() == {"statusCode": 404, "message": "NOT_FOUND"}


def test_reset_and_clock():
    assert httpx.post(BASE + "/_test/reset").status_code == 204
    assert httpx.post(BASE + "/_test/clock", json={"now": "2026-12-12T10:00:00Z"}).status_code == 204


def test_web_is_served():
    web = os.environ.get("WEB_URL", "http://localhost:3000")
    r = httpx.get(web, timeout=10)
    assert r.status_code == 200 and "<div id=\"root\">" in r.text


@pytest.mark.skipif(not os.environ.get("CONTRACT"), reason="set CONTRACT=path/to/openapi.json to check routes")
def test_every_contract_route_exists():
    contract = json.load(open(os.environ["CONTRACT"], encoding="utf-8"))
    prefix = "/api/v1"
    norm = lambda p: re.sub(r"\{[^}]+\}", "{}", p)  # path parameter names may differ
    mine = {norm(p): {m.lower() for m in ms} for p, ms in httpx.get(ROOT_URL + "/openapi.json").json()["paths"].items()}
    missing = []
    for path, methods in contract["paths"].items():
        for method in methods:
            if method.lower() not in mine.get(norm(prefix + path), set()):
                missing.append(f"{method.upper()} {prefix}{path}")
    assert not missing, "Routes missing from the API:\n  " + "\n  ".join(missing)
