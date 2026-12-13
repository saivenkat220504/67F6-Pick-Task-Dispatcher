"""Standalone load-testing script for the live Dockerized Pick Task Dispatcher API."""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import statistics
import time

import httpx

BASE_URL = "http://127.0.0.1:8080/api/v1"


def _pct(values: list[float], p: float) -> float:
    if not values:
        return 0.0
    s = sorted(values)
    idx = min(len(s) - 1, int(len(s) * p))
    return s[idx]


def _stats(latencies: list[float]) -> str:
    if not latencies:
        return "p50=0ms p95=0ms p99=0ms max=0ms"
    return (
        f"p50={statistics.median(latencies):.1f}ms "
        f"p95={_pct(latencies, 0.95):.1f}ms "
        f"p99={_pct(latencies, 0.99):.1f}ms "
        f"max={max(latencies):.1f}ms"
    )


def _reset(hc: httpx.Client) -> None:
    r = hc.post("/_test/reset")
    assert r.status_code == 204, f"reset failed: {r.status_code}"


def _timed_req(method: str, path: str, json_body=None) -> tuple[int, dict | None, float]:
    t0 = time.perf_counter()
    with httpx.Client(base_url=BASE_URL, timeout=20.0) as hc:
        r = hc.request(method, path, json=json_body)
        dt = (time.perf_counter() - t0) * 1000
        body = r.json() if r.content else None
        return r.status_code, body, dt


def scenario_1_shift_start_rush() -> dict:
    with httpx.Client(base_url=BASE_URL, timeout=10.0) as hc:
        _reset(hc)

    def create_op(i: int):
        return _timed_req(
            "POST",
            "/tasks",
            {"order_id": f"S1-{i:03d}", "location": f"A-{i:02d}", "priority": "URGENT" if i % 3 == 0 else "NORMAL"},
        )

    def claim_op(i: int):
        return _timed_req("POST", "/tasks/claim", {"worker_id": f"s1-w-{i:02d}"})

    with ThreadPoolExecutor(max_workers=90) as pool:
        futs = [pool.submit(create_op, i) for i in range(40)] + [
            pool.submit(claim_op, i) for i in range(50)
        ]
        results = [f.result() for f in futs]

    codes = Counter(c for c, _, _ in results)
    lats = [dt for _, _, dt in results]
    claimed_ids = [b["data"]["task_id"] for c, b, _ in results if c == 200 and b]
    claimed_workers = [b["data"]["claimed_by"] for c, b, _ in results if c == 200 and b]

    with httpx.Client(base_url=BASE_URL, timeout=10.0) as hc:
        queued = hc.get("/tasks?status=QUEUED").json()["data"]

    passed = (
        codes.get(500, 0) == 0
        and len(claimed_ids) == len(set(claimed_ids))
        and len(claimed_workers) == len(set(claimed_workers))
        and len(queued) == (codes.get(201, 0) - len(claimed_ids))
    )
    return {"name": "1. Shift-Start Rush", "passed": passed, "codes": dict(codes), "stats": _stats(lats)}


def scenario_2_same_worker_double_tap() -> dict:
    with httpx.Client(base_url=BASE_URL, timeout=10.0) as hc:
        _reset(hc)
        for i in range(15):
            assert hc.post("/tasks", json={"order_id": f"S2-{i:02d}", "location": f"B-{i:02d}", "priority": "NORMAL"}).status_code == 201

    with ThreadPoolExecutor(max_workers=15) as pool:
        results = list(pool.map(lambda _: _timed_req("POST", "/tasks/claim", {"worker_id": "anil"}), range(15)))

    codes = Counter(c for c, _, _ in results)
    lats = [dt for _, _, dt in results]
    with httpx.Client(base_url=BASE_URL, timeout=10.0) as hc:
        held = hc.get("/tasks?worker_id=anil").json()["data"]

    passed = codes.get(500, 0) == 0 and codes.get(200, 0) == 1 and codes.get(409, 0) == 14 and len(held) == 1
    return {"name": "2. Same-Worker Double-Tap", "passed": passed, "codes": dict(codes), "stats": _stats(lats)}


def scenario_3_thundering_herd_expiry() -> dict:
    with httpx.Client(base_url=BASE_URL, timeout=10.0) as hc:
        _reset(hc)
        hc.post("/_test/clock", json={"now": "2026-12-12T09:00:00Z"})
        claimed = []
        for i in range(20):
            hc.post("/tasks", json={"order_id": f"S3-{i:02d}", "location": f"C-{i:02d}", "priority": "NORMAL"})
            r = hc.post("/tasks/claim", json={"worker_id": f"old-w-{i:02d}"})
            assert r.status_code == 200
            claimed.append((r.json()["data"]["task_id"], f"old-w-{i:02d}"))
        hc.post("/_test/clock", json={"now": "2026-12-12T09:01:01Z"})

    def stale_op(pair):
        tid, wid = pair
        return _timed_req("POST", f"/tasks/{tid}/complete", {"worker_id": wid})

    def fresh_op(i: int):
        return _timed_req("POST", "/tasks/claim", {"worker_id": f"new-w-{i:02d}"})

    with ThreadPoolExecutor(max_workers=50) as pool:
        futs = [pool.submit(stale_op, p) for p in claimed] + [pool.submit(fresh_op, i) for i in range(30)]
        results = [f.result() for f in futs]

    codes = Counter(c for c, _, _ in results)
    lats = [dt for _, _, dt in results]
    passed = codes.get(500, 0) == 0 and codes.get(409, 0) == 20 and codes.get(200, 0) == 20 and codes.get(204, 0) == 10
    return {"name": "3. Thundering Herd Expiry", "passed": passed, "codes": dict(codes), "stats": _stats(lats)}


def scenario_4_same_task_mutation_race() -> dict:
    all_codes = Counter()
    all_lats = []
    corrupted = 0

    for i in range(10):
        with httpx.Client(base_url=BASE_URL, timeout=10.0) as hc:
            _reset(hc)
            hc.post("/_test/clock", json={"now": "2026-12-12T10:00:00Z"})
            hc.post("/tasks", json={"order_id": f"S4-{i:02d}", "location": f"D-{i:02d}", "priority": "NORMAL"})
            r_claim = hc.post("/tasks/claim", json={"worker_id": "bina"})
            assert r_claim.status_code == 200, f"S4 claim failed: {r_claim.status_code}"
            tid = r_claim.json()["data"]["task_id"]

        ops = [
            ("POST", f"/tasks/{tid}/heartbeat", {"worker_id": "bina"}),
            ("POST", f"/tasks/{tid}/complete", {"worker_id": "bina"}),
            ("POST", f"/tasks/{tid}/fail", {"worker_id": "bina", "reason": "race"}),
            ("POST", f"/tasks/{tid}/complete", {"worker_id": "outsider"}),
            ("POST", f"/tasks/{tid}/requeue", None),
        ]
        with ThreadPoolExecutor(max_workers=5) as pool:
            res = list(pool.map(lambda op: _timed_req(*op), ops))

        for c, _, dt in res:
            all_codes[c] += 1
            all_lats.append(dt)

        with httpx.Client(base_url=BASE_URL, timeout=10.0) as hc:
            t = hc.get(f"/tasks/{tid}").json()["data"]
            if t["status"] == "DONE" and t["lease_expires_at"] is not None:
                corrupted += 1
            if t["status"] == "QUEUED" and t["claimed_by"] is not None:
                corrupted += 1

    passed = all_codes.get(500, 0) == 0 and corrupted == 0
    return {"name": "4. Same-Task Mutation Race", "passed": passed, "codes": dict(all_codes), "stats": _stats(all_lats)}


def scenario_5_duplicate_creation_race() -> dict:
    with httpx.Client(base_url=BASE_URL, timeout=10.0) as hc:
        _reset(hc)

    payload = {"order_id": "DUP-RACE", "location": "E-01", "priority": "URGENT"}
    with ThreadPoolExecutor(max_workers=15) as pool:
        results = list(pool.map(lambda _: _timed_req("POST", "/tasks", payload), range(15)))

    codes = Counter(c for c, _, _ in results)
    lats = [dt for _, _, dt in results]
    passed = codes.get(500, 0) == 0 and codes.get(201, 0) == 1 and codes.get(400, 0) == 14
    return {"name": "5. Duplicate Creation Race", "passed": passed, "codes": dict(codes), "stats": _stats(lats)}


def scenario_6_read_write_contention() -> dict:
    with httpx.Client(base_url=BASE_URL, timeout=10.0) as hc:
        _reset(hc)
        for i in range(30):
            hc.post("/tasks", json={"order_id": f"S6-{i:02d}", "location": f"F-{i:02d}", "priority": "NORMAL"})

    def write_op(i: int):
        return ("W", *_timed_req("POST", "/tasks/claim", {"worker_id": f"rw-w-{i:02d}"}))

    def read_op(i: int):
        path = "/tasks" if i % 2 == 0 else "/tasks?status=CLAIMED"
        return ("R", *_timed_req("GET", path))

    with ThreadPoolExecutor(max_workers=50) as pool:
        futs = [pool.submit(write_op, i) for i in range(30)] + [pool.submit(read_op, i) for i in range(20)]
        results = [f.result() for f in futs]

    codes = Counter(c for _, c, _, _ in results)
    w_lats = [dt for kind, _, _, dt in results if kind == "W"]
    r_lats = [dt for kind, _, _, dt in results if kind == "R"]
    passed = codes.get(500, 0) == 0 and codes.get(200, 0) == 50
    return {
        "name": "6. Read/Write Contention",
        "passed": passed,
        "codes": dict(codes),
        "stats": f"writes({_stats(w_lats)}) reads({_stats(r_lats)})",
    }


def main() -> None:
    try:
        for fn in (
            scenario_1_shift_start_rush,
            scenario_2_same_worker_double_tap,
            scenario_3_thundering_herd_expiry,
            scenario_4_same_task_mutation_race,
            scenario_5_duplicate_creation_race,
            scenario_6_read_write_contention,
        ):
            res = fn()
            status = "PASS" if res["passed"] else "FAIL"
            print(f"[{status}] {res['name']} | codes={res['codes']} | {res['stats']}")
    finally:
        with httpx.Client(base_url=BASE_URL, timeout=10.0) as hc:
            _reset(hc)


if __name__ == "__main__":
    main()
