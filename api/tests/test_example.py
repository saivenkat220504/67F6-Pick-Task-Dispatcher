def test_create_and_list(client):
    client.post("/api/v1/_test/clock", json={"now": "2026-12-12T10:00:00Z"})
    r = client.post("/api/v1/example/notes", json={"title": "first"})
    assert r.status_code == 201
    assert r.json() == {"data": {"id": 1, "title": "first", "created_at": "2026-12-12T10:00:00Z"},
                        "statusCode": 201, "message": "SUCCESS"}
    assert len(client.get("/api/v1/example/notes").json()["data"]) == 1


def test_error_codes(client):
    assert client.post("/api/v1/example/notes", json={"title": "forbidden"}).json() == \
        {"statusCode": 409, "message": "TITLE_NOT_ALLOWED"}
    assert client.post("/api/v1/example/notes", json={}).json()["message"] == "VALIDATION_ERROR"
    assert client.get("/api/v1/example/notes/99").json()["message"] == "NOTE_NOT_FOUND"
    assert client.get("/api/v1/nope").json() == {"statusCode": 404, "message": "NOT_FOUND"}


def test_reset_empties_tables(client):
    client.post("/api/v1/example/notes", json={"title": "x"})
    client.post("/api/v1/_test/reset")
    assert client.get("/api/v1/example/notes").json()["data"] == []
