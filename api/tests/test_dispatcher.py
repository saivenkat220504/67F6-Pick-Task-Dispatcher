from concurrent.futures import ThreadPoolExecutor

import httpx

BASE = "/api/v1"


def _set_clock(client, iso_ts: str) -> None:
    r = client.post(f"{BASE}/_test/clock", json={"now": iso_ts})
    assert r.status_code == 204


def _create_task(client, order_id: str, location: str, priority: str = "NORMAL"):
    return client.post(
        f"{BASE}/tasks",
        json={"order_id": order_id, "location": location, "priority": priority},
    )


def _claim(client, worker_id: str):
    return client.post(f"{BASE}/tasks/claim", json={"worker_id": worker_id})


def test_priority_and_fifo_ordering(client):
    _set_clock(client, "2026-12-12T09:00:00Z")
    r1 = _create_task(client, "88001", "A-01", "NORMAL")
    assert r1.status_code == 201

    _set_clock(client, "2026-12-12T09:01:00Z")
    r2 = _create_task(client, "88002", "A-02", "NORMAL")
    assert r2.status_code == 201

    _set_clock(client, "2026-12-12T09:02:00Z")
    r3 = _create_task(client, "88003", "A-03", "URGENT")
    assert r3.status_code == 201

    listed = client.get(f"{BASE}/tasks").json()["data"]
    assert [t["order_id"] for t in listed] == ["88001", "88002", "88003"]

    c1 = _claim(client, "w1")
    assert c1.status_code == 200
    assert c1.json()["data"]["order_id"] == "88003"

    c2 = _claim(client, "w2")
    assert c2.status_code == 200
    assert c2.json()["data"]["order_id"] == "88001"

    c3 = _claim(client, "w3")
    assert c3.status_code == 200
    assert c3.json()["data"]["order_id"] == "88002"

    c4 = _claim(client, "w4")
    assert c4.status_code == 204


def test_one_task_per_worker(client):
    _set_clock(client, "2026-12-12T09:00:00Z")
    _create_task(client, "88010", "B-01", "NORMAL")
    _create_task(client, "88011", "B-02", "NORMAL")

    c1 = _claim(client, "w1")
    assert c1.status_code == 200

    c2 = _claim(client, "w1")
    assert c2.status_code == 409
    assert c2.json()["message"] == "WORKER_BUSY"


def test_picker_can_claim_next_task_immediately_after_fail(client):
    _set_clock(client, "2026-12-12T09:00:00Z")
    ta = _create_task(client, "88015", "B-03", "NORMAL").json()["data"]
    _set_clock(client, "2026-12-12T09:00:01Z")
    tb = _create_task(client, "88016", "B-04", "NORMAL").json()["data"]

    _set_clock(client, "2026-12-12T09:02:00Z")
    c1 = _claim(client, "bina")
    assert c1.status_code == 200
    assert c1.json()["data"]["task_id"] == ta["task_id"]

    f1 = client.post(
        f"{BASE}/tasks/{ta['task_id']}/fail",
        json={"worker_id": "bina", "reason": "empty shelf"},
    )
    assert f1.status_code == 200
    assert f1.json()["data"]["status"] == "QUEUED"
    assert f1.json()["data"]["claimed_by"] is None

    # Immediately at the exact same timestamp, bina can claim Task B
    c2 = _claim(client, "bina")
    assert c2.status_code == 200
    assert c2.json()["data"]["task_id"] == tb["task_id"]


def test_lease_expiry_and_no_attempt_penalty(client):
    _set_clock(client, "2026-12-12T09:00:00Z")
    t1 = _create_task(client, "88020", "C-01", "NORMAL").json()["data"]
    _set_clock(client, "2026-12-12T09:01:00Z")
    _create_task(client, "88021", "C-02", "NORMAL")

    _set_clock(client, "2026-12-12T09:03:00Z")
    c1 = _claim(client, "w1")
    assert c1.status_code == 200
    assert c1.json()["data"]["task_id"] == t1["task_id"]

    # Advance past 1-minute lease (expires at 09:04:00Z)
    _set_clock(client, "2026-12-12T09:04:01Z")

    hb = client.post(f"{BASE}/tasks/{t1['task_id']}/heartbeat", json={"worker_id": "w1"})
    assert hb.status_code == 409
    assert hb.json()["message"] == "CLAIM_EXPIRED"

    fetched = client.get(f"{BASE}/tasks/{t1['task_id']}").json()["data"]
    assert fetched["status"] == "QUEUED"
    assert fetched["attempts"] == 0
    assert fetched["created_at"] == "2026-12-12T09:00:00Z"

    # Also verify complete after expiry returns 409
    c2 = _claim(client, "w2")
    assert c2.status_code == 200
    assert c2.json()["data"]["task_id"] == t1["task_id"]

    _set_clock(client, "2026-12-12T09:05:02Z")
    comp = client.post(f"{BASE}/tasks/{t1['task_id']}/complete", json={"worker_id": "w2"})
    assert comp.status_code == 409
    assert comp.json()["message"] == "CLAIM_EXPIRED"


def test_boundary_heartbeat_at_exact_expiry(client):
    _set_clock(client, "2026-12-12T09:03:00Z")
    t = _create_task(client, "88030", "D-01", "NORMAL").json()["data"]
    c = _claim(client, "w1")
    assert c.status_code == 200
    assert c.json()["data"]["lease_expires_at"] == "2026-12-12T09:04:00Z"

    # Heartbeat at exact expiry timestamp
    _set_clock(client, "2026-12-12T09:04:00Z")
    hb = client.post(f"{BASE}/tasks/{t['task_id']}/heartbeat", json={"worker_id": "w1"})
    assert hb.status_code == 200
    assert hb.json()["data"]["lease_expires_at"] == "2026-12-12T09:05:00Z"


def test_failure_backoff_and_supervisor_escalation(client):
    _set_clock(client, "2026-12-12T09:00:00Z")
    t = _create_task(client, "88040", "E-01", "NORMAL").json()["data"]
    tid = t["task_id"]

    # Fail #1 at 09:04:00 -> available_at = 09:05:00 (60s)
    _set_clock(client, "2026-12-12T09:04:00Z")
    assert _claim(client, "w1").status_code == 200
    f1 = client.post(f"{BASE}/tasks/{tid}/fail", json={"worker_id": "w1", "reason": "err1"})
    assert f1.status_code == 200
    assert f1.json()["data"]["status"] == "QUEUED"
    assert f1.json()["data"]["attempts"] == 1
    assert f1.json()["data"]["available_at"] == "2026-12-12T09:05:00Z"

    _set_clock(client, "2026-12-12T09:04:59Z")
    assert _claim(client, "w1").status_code == 204

    # Fail #2 at 09:05:00 -> available_at = 09:07:00 (120s)
    _set_clock(client, "2026-12-12T09:05:00Z")
    assert _claim(client, "w1").status_code == 200
    f2 = client.post(f"{BASE}/tasks/{tid}/fail", json={"worker_id": "w1", "reason": "err2"})
    assert f2.status_code == 200
    assert f2.json()["data"]["attempts"] == 2
    assert f2.json()["data"]["available_at"] == "2026-12-12T09:07:00Z"

    # Fail #3 at 09:07:00 -> available_at = 09:10:00 (180s)
    _set_clock(client, "2026-12-12T09:07:00Z")
    assert _claim(client, "w1").status_code == 200
    f3 = client.post(f"{BASE}/tasks/{tid}/fail", json={"worker_id": "w1", "reason": "err3"})
    assert f3.status_code == 200
    assert f3.json()["data"]["attempts"] == 3
    assert f3.json()["data"]["available_at"] == "2026-12-12T09:10:00Z"

    # Fail #4 at 09:10:00 -> NEEDS_SUPERVISOR
    _set_clock(client, "2026-12-12T09:10:00Z")
    assert _claim(client, "w1").status_code == 200
    f4 = client.post(f"{BASE}/tasks/{tid}/fail", json={"worker_id": "w1", "reason": "err4"})
    assert f4.status_code == 200
    assert f4.json()["data"]["status"] == "NEEDS_SUPERVISOR"
    assert f4.json()["data"]["attempts"] == 4

    # Never handed out on claim
    _set_clock(client, "2026-12-12T10:00:00Z")
    assert _claim(client, "w1").status_code == 204


def test_supervisor_requeue(client):
    _set_clock(client, "2026-12-12T09:00:00Z")
    t = _create_task(client, "88050", "F-01", "NORMAL").json()["data"]
    tid = t["task_id"]

    # Requeue QUEUED -> 409
    assert client.post(f"{BASE}/tasks/{tid}/requeue").status_code == 409

    # Drive to NEEDS_SUPERVISOR
    ts = [
        "2026-12-12T09:00:00Z",
        "2026-12-12T09:01:00Z",
        "2026-12-12T09:03:00Z",
        "2026-12-12T09:06:00Z",
    ]
    for i, t_str in enumerate(ts, start=1):
        _set_clock(client, t_str)
        assert _claim(client, "w1").status_code == 200
        # Requeue CLAIMED -> 409
        if i == 1:
            assert client.post(f"{BASE}/tasks/{tid}/requeue").status_code == 409
        assert client.post(f"{BASE}/tasks/{tid}/fail", json={"worker_id": "w1", "reason": f"e{i}"}).status_code == 200

    _set_clock(client, "2026-12-12T09:15:00Z")
    rq = client.post(f"{BASE}/tasks/{tid}/requeue")
    assert rq.status_code == 200
    data = rq.json()["data"]
    assert data["status"] == "QUEUED"
    assert data["attempts"] == 0
    assert data["claimed_by"] is None
    assert data["lease_expires_at"] is None
    assert data["created_at"] == "2026-12-12T09:00:00Z"
    assert data["available_at"] == "2026-12-12T09:15:00Z"

    # Claim and complete, then requeue DONE -> 409
    assert _claim(client, "w1").status_code == 200
    assert client.post(f"{BASE}/tasks/{tid}/complete", json={"worker_id": "w1"}).status_code == 200
    assert client.post(f"{BASE}/tasks/{tid}/requeue").status_code == 409


def test_duplicate_completion_and_creation(client):
    _set_clock(client, "2026-12-12T09:00:00Z")
    r1 = _create_task(client, "88060", "G-01", "NORMAL")
    assert r1.status_code == 201
    tid = r1.json()["data"]["task_id"]

    # Exact duplicate -> 400
    r_dup = _create_task(client, "88060", "G-01", "NORMAL")
    assert r_dup.status_code == 400
    assert r_dup.json()["message"] == "DUPLICATE_TASK"

    # Different location or priority -> 201
    assert _create_task(client, "88060", "G-02", "NORMAL").status_code == 201
    assert _create_task(client, "88060", "G-01", "URGENT").status_code == 201

    # Complete twice -> second is 409
    c = _claim(client, "w1")
    assert c.status_code == 200
    claimed_id = c.json()["data"]["task_id"]
    assert client.post(f"{BASE}/tasks/{claimed_id}/complete", json={"worker_id": "w1"}).status_code == 200
    c2 = client.post(f"{BASE}/tasks/{claimed_id}/complete", json={"worker_id": "w1"})
    assert c2.status_code == 409
    assert c2.json()["message"] == "ALREADY_DONE"


def test_invalid_requests_and_state_transitions(client):
    # Blank fields -> 400 "invalid request"
    for payload in [
        {"order_id": "   ", "location": "A-01", "priority": "NORMAL"},
        {"order_id": "88070", "location": "", "priority": "NORMAL"},
    ]:
        r = client.post(f"{BASE}/tasks", json=payload)
        assert r.status_code == 400
        assert r.json()["message"] == "invalid request"

    r_blank_w = client.post(f"{BASE}/tasks/claim", json={"worker_id": "  "})
    assert r_blank_w.status_code == 400
    assert r_blank_w.json()["message"] == "invalid request"

    t = _create_task(client, "88071", "H-01", "NORMAL").json()["data"]
    tid = t["task_id"]

    # Completing QUEUED task -> 409
    assert client.post(f"{BASE}/tasks/{tid}/complete", json={"worker_id": "w1"}).status_code == 409

    # Worker A claims; Worker B tries heartbeat/complete/fail -> 409
    assert _claim(client, "worker-a").status_code == 200
    for ep in ("heartbeat", "complete", "fail"):
        r = client.post(f"{BASE}/tasks/{tid}/{ep}", json={"worker_id": "worker-b"})
        assert r.status_code == 409
        assert r.json()["message"] == "NOT_YOUR_TASK"

    # Complete, then heartbeat/fail DONE task -> 409
    assert client.post(f"{BASE}/tasks/{tid}/complete", json={"worker_id": "worker-a"}).status_code == 200
    assert client.post(f"{BASE}/tasks/{tid}/heartbeat", json={"worker_id": "worker-a"}).status_code == 409
    assert client.post(f"{BASE}/tasks/{tid}/fail", json={"worker_id": "worker-a"}).status_code == 409


def test_concurrency_rush_against_live_mysql():
    live_base = "http://127.0.0.1:8080/api/v1"
    with httpx.Client(base_url=live_base, timeout=10.0) as hc:
        assert hc.post("/_test/reset").status_code == 204
        for i in range(25):
            r = hc.post(
                "/tasks",
                json={"order_id": f"RUSH-{i:03d}", "location": f"Z-{i:02d}", "priority": "NORMAL"},
            )
            assert r.status_code == 201

    worker_ids = [f"scanner-{i:02d}" for i in range(40)] + ["scanner-00", "scanner-01"]

    def do_claim(wid: str):
        with httpx.Client(base_url=live_base, timeout=15.0) as hc:
            r = hc.post("/tasks/claim", json={"worker_id": wid})
            return wid, r.status_code, r.json() if r.status_code == 200 else None

    try:
        with ThreadPoolExecutor(max_workers=42) as pool:
            results = list(pool.map(do_claim, worker_ids))

        claimed_tasks = [(wid, body["data"]["task_id"]) for wid, code, body in results if code == 200]
        other_codes = [code for _, code, _ in results if code != 200]

        assert len(claimed_tasks) == 25, f"expected 25 claimed, got {len(claimed_tasks)}; other_codes={other_codes}"
        assert len({tid for _, tid in claimed_tasks}) == 25
        assert len({wid for wid, _ in claimed_tasks}) == 25
        assert all(code in (204, 409) for code in other_codes), f"unexpected codes: {other_codes}"
    finally:
        with httpx.Client(base_url=live_base, timeout=10.0) as hc:
            hc.post("/_test/reset")
