from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from fastapi.testclient import TestClient

from confmind import db
from confmind.api import create_app

ROOT = "/api/v1/conferences/PTU-2026"
CODE = "CF-100002"


@pytest.fixture
def meeting(tmp_path):
    path = tmp_path / "race.db"
    return path, create_app(path, organizer_token="test")


def race(app, count, operation):
    barrier = Barrier(count, timeout=30)

    def run(i):
        if app is None:
            barrier.wait()
            return operation(None, i)
        with TestClient(app) as client:
            barrier.wait()
            return operation(client, i)

    with ThreadPoolExecutor(max_workers=count) as pool:
        return list(pool.map(run, range(count)))


@pytest.mark.parametrize("http", [False, True])
def test_single_checkin(meeting, http):
    path, app = meeting

    def checkin(client, i):
        if not http:
            return db.perform_checkin(path, db.DEMO_CONFERENCE_CODE, CODE).already_checked_in
        response = client.post(ROOT + "/checkins", json={"checkin_code": CODE})
        assert response.status_code == 200
        return response.json()["already_checked_in"]

    before = db.get_conference_overview(path, db.DEMO_CONFERENCE_CODE).conference.stats
    results = race(app if http else None, 16, checkin)
    assert results.count(False) == 1 and results.count(True) == 15
    with db.open_read_connection(path) as conn:
        assert (
            conn.execute(
                "SELECT count(*) FROM checkins JOIN registrations r ON registration_id=r.id WHERE checkin_code=?",
                (CODE,),
            ).fetchone()[0]
            == 1
        )
        assert (
            conn.execute("SELECT count(*) FROM checkins").fetchone()[0]
            == before.checked_in_count + 1
        )
    assert (
        db.get_conference_overview(path, db.DEMO_CONFERENCE_CODE).conference.stats.checked_in_count
        == before.checked_in_count + 1
    )


@pytest.mark.parametrize("same", [True, False])
def test_concurrent_registration(meeting, same):
    path, app = meeting

    def register(client, i):
        return client.post(
            ROOT + "/registrations",
            json={"name": "模拟", "contact": f"demo-{0 if same else i}@example.invalid"},
        )

    responses = race(app, 12, register)
    expected = 1 if same else 12
    assert sorted(r.status_code for r in responses) == [201] * expected + [409] * (12 - expected)
    codes = {r.json()["checkin_code"] for r in responses if r.status_code == 201}
    assert len(codes) == expected
    with db.open_read_connection(path) as conn:
        assert (
            conn.execute(
                "SELECT count(*) FROM registrations WHERE contact LIKE 'demo-%'"
            ).fetchone()[0]
            == expected
        )


def test_downloads(meeting):
    path, app = meeting
    item = db.list_materials(path, db.DEMO_CONFERENCE_CODE)[0]
    responses = race(app, 16, lambda client, i: client.post(f"{ROOT}/materials/{item.id}/download"))
    assert all(r.status_code == 200 for r in responses)
    assert (
        db.list_materials(path, db.DEMO_CONFERENCE_CODE)[0].download_count
        == item.download_count + 16
    )


def test_cancel_vs_checkin(meeting):
    path, app = meeting
    reg = db.get_registration_by_checkin_code(path, db.DEMO_CONFERENCE_CODE, CODE)

    def compete(client, i):
        if i:
            return client.patch(
                f"{ROOT}/registrations/{reg.id}/status",
                headers={"X-Organizer-Token": "test"},
                json={"status": "cancelled"},
            )
        return client.post(ROOT + "/checkins", json={"checkin_code": CODE})

    responses = race(app, 2, compete)
    assert sorted(r.status_code for r in responses) == [200, 409]
    with db.open_read_connection(path) as conn:
        status = conn.execute("SELECT status FROM registrations WHERE id=?", (reg.id,)).fetchone()[
            0
        ]
        count = conn.execute(
            "SELECT count(*) FROM checkins WHERE registration_id=?", (reg.id,)
        ).fetchone()[0]
        assert (status, count) == (
            ("checked_in", 1) if responses[0].status_code == 200 else ("cancelled", 0)
        )


def test_retry_rollback_and_close(meeting, monkeypatch):
    import sqlite3
    from unittest.mock import Mock

    path, _ = meeting
    conn = db.get_connection(path)
    connect = Mock(
        side_effect=[
            sqlite3.OperationalError("database is locked"),
            sqlite3.OperationalError("busy"),
            conn,
        ]
    )
    with monkeypatch.context() as patch:
        patch.setattr(db, "get_connection", connect)
        with pytest.raises(RuntimeError, match="中断"), db.write_transaction(path) as writer:
            writer.execute("UPDATE materials SET download_count=0")
            raise RuntimeError("中断")
    assert connect.call_count == 3
    with pytest.raises(sqlite3.ProgrammingError):
        conn.execute("SELECT 1")
    with db.open_read_connection(path) as reader:
        assert reader.execute("SELECT min(download_count) FROM materials").fetchone()[0] > 0
    with pytest.raises(sqlite3.ProgrammingError):
        reader.execute("SELECT 1")
