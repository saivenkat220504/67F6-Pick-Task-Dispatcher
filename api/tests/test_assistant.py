BASE = "/api/v1"


def _set_clock(client, iso_ts: str) -> None:
    assert client.post(f"{BASE}/_test/clock", json={"now": iso_ts}).status_code == 204


def _make_supervisor_task(client, order_id: str, location: str, reason: str) -> str:
    _set_clock(client, "2026-12-12T09:00:00Z")
    r = client.post(
        f"{BASE}/tasks",
        json={"order_id": order_id, "location": location, "priority": "NORMAL"},
    )
    assert r.status_code == 201
    tid = r.json()["data"]["task_id"]

    times = [
        "2026-12-12T09:00:00Z",
        "2026-12-12T09:01:00Z",
        "2026-12-12T09:03:00Z",
        "2026-12-12T09:06:00Z",
    ]
    for ts in times:
        _set_clock(client, ts)
        assert client.post(f"{BASE}/tasks/claim", json={"worker_id": "w-fail"}).status_code == 200
        assert (
            client.post(
                f"{BASE}/tasks/{tid}/fail",
                json={"worker_id": "w-fail", "reason": reason},
            ).status_code
            == 200
        )
    return tid


def test_assistant_query_blank_rejected(client):
    r = client.post(f"{BASE}/assistant/query", json={"prompt": "   "})
    assert r.status_code == 400
    assert r.json()["message"] == "invalid request"


def test_assistant_worker_and_status_queries(client):
    _set_clock(client, "2026-12-12T09:00:00Z")
    client.post(f"{BASE}/tasks", json={"order_id": "ORD-1", "location": "A-01", "priority": "NORMAL"})
    client.post(f"{BASE}/tasks/claim", json={"worker_id": "alice"})

    r_worker = client.post(f"{BASE}/assistant/query", json={"prompt": "What is stuck with alice?"})
    assert r_worker.status_code == 200
    data = r_worker.json()["data"]
    assert data["proposed_action"]["action_type"] == "NONE"
    assert "alice" in data["proposal_summary"]
    assert "ORD-1" in data["proposal_summary"]

    r_status = client.post(f"{BASE}/assistant/query", json={"prompt": "Give me queue status"})
    assert r_status.status_code == 200
    sdata = r_status.json()["data"]
    assert sdata["proposed_action"]["action_type"] == "NONE"
    assert "CLAIMED=1" in sdata["proposal_summary"]


def test_assistant_requeue_proposal_and_confirm(client):
    tid1 = _make_supervisor_task(client, "ORD-RICE", "RICE-01", "empty shelf")
    tid2 = _make_supervisor_task(client, "ORD-MILK", "DAIRY-02", "damaged box")

    _set_clock(client, "2026-12-12T09:20:00Z")
    q = client.post(
        f"{BASE}/assistant/query",
        json={"prompt": "Requeue all tasks that failed for empty shelf"},
    )
    assert q.status_code == 200
    qdata = q.json()["data"]
    assert qdata["status"] == "PROPOSED"
    assert qdata["proposed_action"]["action_type"] == "REQUEUE_TASKS"
    assert qdata["proposed_action"]["target_task_ids"] == [tid1]
    log_id = qdata["log_id"]

    # Before confirm: tid1 is still NEEDS_SUPERVISOR
    t1_before = client.get(f"{BASE}/tasks/{tid1}").json()["data"]
    assert t1_before["status"] == "NEEDS_SUPERVISOR"

    # Confirm executes requeue
    _set_clock(client, "2026-12-12T09:21:00Z")
    conf = client.post(f"{BASE}/assistant/logs/{log_id}/confirm")
    assert conf.status_code == 200
    cdata = conf.json()["data"]
    assert cdata["status"] == "CONFIRMED"
    assert cdata["executed_count"] == 1
    assert cdata["requeued_task_ids"] == [tid1]

    # After confirm: tid1 is QUEUED with attempts == 0; tid2 untouched
    t1_after = client.get(f"{BASE}/tasks/{tid1}").json()["data"]
    assert t1_after["status"] == "QUEUED"
    assert t1_after["attempts"] == 0
    t2_after = client.get(f"{BASE}/tasks/{tid2}").json()["data"]
    assert t2_after["status"] == "NEEDS_SUPERVISOR"

    # Double confirm -> 409
    assert client.post(f"{BASE}/assistant/logs/{log_id}/confirm").status_code == 409

    # Logs endpoint returns newest first
    logs = client.get(f"{BASE}/assistant/logs").json()["data"]
    assert len(logs) == 1
    assert logs[0]["log_id"] == log_id
    assert logs[0]["status"] == "CONFIRMED"
