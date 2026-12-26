import csv
import io
import json
import struct
import zlib
from unittest.mock import Mock

import httpx
import pytest
import qrcode
from fastapi.testclient import TestClient

from confmind import db
from confmind.api import create_app
from confmind.qr import render_qr_png

BASE = "/api/v1/conferences"
ROOT = BASE + "/PTU-2026"
OTHER = BASE + "/PTU-NEW"
REG = ROOT + "/registrations"
AUTH = {"X-Organizer-Token": "ptu-demo-2026"}
VERIFY = "/api/v1/organizer/verify"
CONF = {
    "code": " ptu-new ",
    "title": "模拟研讨会",
    "venue": "PTU 会场",
    "organizer": "PTU",
    "start_date": "2028-02-29",
    "end_date": "2028-03-01",
}
SESSION = {
    "title": "Web 研讨",
    "speaker": "模拟讲者",
    "room": "A1",
    "start_time": "2028-02-29 09:00",
    "end_time": "2028-02-29T10:00",
}
MATERIAL = {"title": "模拟资料", "category": "slides", "file_url": "/materials/demo.pdf"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("CONFMIND_ORGANIZER_TOKEN", "  ")
    monkeypatch.delenv("CONFMIND_LLM_API_KEY", raising=False)
    with TestClient(create_app(tmp_path / "test.db")) as client:
        yield client


def test_auth(client, tmp_path, monkeypatch):
    for headers in (
        {},
        {"X-Organizer-Token": "wrong"},
        {"X-Organizer-Token": "   "},
        {"Authorization": "Basic ptu-demo-2026"},
        {"Authorization": "Bearer  "},
        {"Authorization": " Bearer wrong"},
    ):
        result = client.post(VERIFY, headers=headers)
        assert result.status_code == 401 and result.headers["www-authenticate"] == "Bearer"
        assert "口令" in result.json()["detail"]
    for headers in (
        AUTH,
        {"Authorization": "Bearer ptu-demo-2026"},
        {"Authorization": "bearer  ptu-demo-2026", "X-Organizer-Token": "wrong"},
        [("X-Organizer-Token", "bad"), *AUTH.items()],
    ):
        assert client.post(VERIFY, headers=headers).json() == {
            "authorized": True,
            "role": "organizer",
        }
    for method, path in [
        ("post", BASE),
        ("post", ROOT + "/sessions"),
        ("put", ROOT + "/sessions/1"),
        ("delete", ROOT + "/sessions/1"),
        ("get", REG),
        ("get", REG + "/export.csv"),
        ("patch", REG + "/1/status"),
        ("post", ROOT + "/materials"),
        ("post", ROOT + "/announcements"),
    ]:
        assert client.request(method, path).status_code == 401
    monkeypatch.setenv("CONFMIND_ORGANIZER_TOKEN", " env ")
    for explicit, token, wrong in [(" ", "env", "ptu-demo-2026"), (" custom ", "custom", "env")]:
        with TestClient(create_app(tmp_path / "auth.db", explicit)) as other:
            assert (
                other.post(VERIFY, headers={"Authorization": "Bearer " + token}).status_code == 200
            )
            assert other.post(VERIFY, headers={"X-Organizer-Token": wrong}).status_code == 401


def test_conference(client):
    response = client.post(BASE, json=CONF, headers=AUTH)
    assert response.status_code == 201
    assert response.json()["code"] == "PTU-NEW" and response.json()["is_demo"]
    assert client.post(BASE, json=CONF, headers=AUTH).status_code == 409
    for patch in (
        {"start_date": "2028-03-02"},
        {"end_date": "2028-02-30"},
        {"start_date": "20280228"},
        {"code": "_abc"},
        {"title": "   "},
        {"venue": " x "},
        {"organizer": "  "},
    ):
        assert client.post(BASE, json=CONF | patch, headers=AUTH).status_code == 422
    for path in (
        "sessions",
        "materials",
        "announcements",
        "registrations",
        "registrations/export.csv",
    ):
        assert client.get(BASE + "/UNKNOWN/" + path, headers=AUTH).status_code == 404


@pytest.mark.parametrize(
    "start,end,order,expected",
    [
        ("2026-02-30 09:00", "2026-03-01 10:00", 1, 422),
        ("上午场", "2026-02-29T10:00", 1, 422),
        ("2026-01-01 24:00", "2026-01-02 01:00", 1, 422),
        ("2026-01-01 09:00+07:60", "2026-01-01 10:00+0800", 1, 422),
        ("2026-01-01 09:00", "2026-01-01T10:00Z", 1, 422),
        ("2026-01-01 09:00+0800", "2026-01-01T01:00Z", 1, 422),
        ("上午场", "下午场", 10000, 422),
        ("上午场", "下午场", 9999, 201),
        ("2028-02-29 09:00+08:00", "2028-02-29T01:00:00.100Z", 0, 201),
    ],
)
def test_session_time_and_order(client, start, end, order, expected):
    payload = dict(SESSION, start_time=start, end_time=end, sort_order=order)
    assert client.post(ROOT + "/sessions", headers=AUTH, json=payload).status_code == expected
    update = client.put(ROOT + "/sessions/1", headers=AUTH, json=payload)
    assert update.status_code == (200 if expected == 201 else 422)


@pytest.mark.parametrize(
    "url,expected",
    [
        ("https://", 422),
        ("https:///path", 422),
        ("https://?q=x", 422),
        ("https://:8080/a", 422),
        ("//example.invalid", 422),
        ("/a b", 422),
        ("/a\\b", 422),
        ("/a\x00b", 422),
        ("/a\x7fb", 422),
        (" /local", 422),
        ("https://example.invalid/\n", 422),
        ("/local", 201),
        ("HtTpS://example.invalid:8080/a?q=x#p", 201),
    ],
)
def test_material_url(client, url, expected):
    response = client.post(ROOT + "/materials", headers=AUTH, json=dict(MATERIAL, file_url=url))
    assert response.status_code == expected


def test_session_material(client):
    assert client.post(BASE, json=CONF, headers=AUTH).status_code == 201
    sessions = OTHER + "/sessions"
    for patch in ({"end_time": SESSION["start_time"]}, {"room": " "}, {"sort_order": 10000}):
        assert client.post(sessions, headers=AUTH, json=SESSION | patch).status_code == 422
    response = client.post(sessions, headers=AUTH, json=SESSION)
    assert response.status_code == 201
    item = response.json()
    assert client.get(sessions, params={"track": "主会场", "q": "WEB"}).json() == [item]
    assert client.get(sessions, params={"track": "其他"}).json() == []
    assert client.get(sessions, params={"q": "不存在"}).json() == []
    suffix = f"/sessions/{item['id']}"
    assert client.put(ROOT + suffix, json=SESSION, headers=AUTH).status_code == 404
    assert client.delete(ROOT + suffix, headers=AUTH).status_code == 404
    assert (
        client.put(OTHER + suffix, json=dict(SESSION, room="B2"), headers=AUTH).json()["room"]
        == "B2"
    )
    data = dict(MATERIAL, session_id=item["id"])
    assert client.post(ROOT + "/materials", json=data, headers=AUTH).status_code == 404
    for url in ("javascript:alert(1)", "data:text/plain,x", "file:///x", "//example.invalid"):
        assert (
            client.post(
                OTHER + "/materials", json=dict(data, file_url=url), headers=AUTH
            ).status_code
            == 422
        )
    response = client.post(OTHER + "/materials", json=data, headers=AUTH)
    assert response.status_code == 201
    download = f"/materials/{response.json()['id']}/download"
    assert client.post(ROOT + download).status_code == 404
    assert client.post(OTHER + download).json()["download_count"] == 1
    assert client.delete(OTHER + suffix, headers=AUTH).json() == {"deleted": True, "id": item["id"]}
    assert client.get(sessions).json() == []
    assert client.get(OTHER + "/materials").json()[0]["session_id"] is None


def test_announcement(client):
    path = ROOT + "/announcements"
    assert client.post(path, json={"title": "公告", "body": " "}, headers=AUTH).status_code == 422
    posted = client.post(path, json={"title": "模拟公告", "body": "现场指引"}, headers=AUTH)
    assert posted.status_code == 201 and posted.json()["level"] == "info"
    assert client.get(path).json()[0] == posted.json()


def test_public_responses_never_expose_contact(client):
    contact = "private@example.invalid"
    reg = client.post(REG, json={"name": "模拟", "contact": contact}).json()
    assert reg["contact"] == contact
    assert reg in client.get(REG, headers=AUTH).json()
    assert contact in client.get(REG + "/export.csv", headers=AUTH).text
    path = f"{REG}/{reg['id']}/status"
    for status in ("cancelled", "registered"):
        changed = client.patch(path, headers=AUTH, json={"status": status}).json()
        assert changed["registration"]["contact"] == contact
    overview = client.get(ROOT + "/overview")
    assert any(r["id"] == reg["id"] for r in overview.json()["registrations"])
    checkin = client.post(ROOT + "/checkins", json={"checkin_code": reg["checkin_code"]})
    assert checkin.json()["registration"]["id"] == reg["id"]
    for response in (overview, checkin):
        assert '"contact"' not in response.text
        assert contact not in response.text


def test_random_checkin_code_bounds(client, monkeypatch):
    for i, expected in enumerate(("CF-100000", "CF-999998")):
        monkeypatch.setattr(db.secrets, "randbelow", lambda n, i=i: n - 1 if i else 0)
        data = {"name": "模拟", "contact": f"bounds{i}@example.invalid"}
        assert client.post(REG, json=data).json()["checkin_code"] == expected
    assert client.post(ROOT + "/checkins", json={"checkin_code": "CF-999999"}).status_code == 404
    assert client.get(REG + "/CF-999999/qrcode").status_code == 404


def test_registration(client, tmp_path, monkeypatch):
    for data in ({"name": " ", "contact": "abc"}, {"name": "模拟", "contact": "   "}):
        assert client.post(REG, json=data).status_code == 422
    monkeypatch.setattr(db.secrets, "randbelow", Mock(side_effect=[1, 123]))
    reg = client.post(
        REG, json={"name": "模拟", "organization": "A%_\\Z", "contact": "TEST@example.invalid"}
    ).json()
    assert reg["checkin_code"] == "CF-100123"
    for q in ("%", "_", "\\", "test@", "cf-100123"):
        assert client.get(REG, params={"status": "registered", "q": q}, headers=AUTH).json() == [
            reg
        ]
    assert client.get(REG, params={"status": "cancelled"}, headers=AUTH).json() == []
    path = f"{REG}/{reg['id']}/status"
    assert client.post(BASE, json=CONF, headers=AUTH).status_code == 201
    payload = {"status": "cancelled", "reason": "模拟取消"}
    assert client.patch(path.replace(ROOT, OTHER), headers=AUTH, json=payload).status_code == 404
    first = client.patch(path, headers=AUTH, json=payload).json()
    assert first["changed"] and first["previous_status"] == "registered"
    assert first["registration"]["status"] == "cancelled"
    assert not client.patch(path, headers=AUTH, json=payload).json()["changed"]
    assert client.get(REG + "/CF-100123/qrcode").status_code == 409
    assert client.post(ROOT + "/checkins", json={"checkin_code": "CF-100123"}).status_code == 409
    assert client.patch(path, headers=AUTH, json={"status": "registered"}).json()["changed"]
    with db.open_read_connection(tmp_path / "test.db") as conn:
        rows = conn.execute(
            "SELECT from_status,to_status,reason,operator FROM registration_audits WHERE registration_id=? ORDER BY id",
            (reg["id"],),
        )
        assert list(map(tuple, rows)) == [
            ("registered", "cancelled", "模拟取消", "会务管理员"),
            ("cancelled", "registered", "", "会务管理员"),
        ]
    for status in ("registered", "cancelled"):
        assert (
            client.patch(REG + "/1/status", headers=AUTH, json={"status": status}).status_code
            == 409
        )


def test_csv(client, tmp_path):
    values = ["=SUM(1,1)", "+cmd", "-1", "@foo", "  =1", "\tx", "\rx", 'A,"B"\nC']
    with db.write_transaction(tmp_path / "test.db") as conn:
        conn.execute("UPDATE registrations SET name=? WHERE id=?", (values[0], 2))
        for i, value in enumerate(values[1:]):
            conn.execute(
                "INSERT INTO registrations(conference_code,name,contact,checkin_code,created_at) VALUES ('PTU-2026',?,?,?,'now')",
                (value, f"csv{i}", f"CF-20000{i}"),
            )
    path = REG + "/export.csv"
    response = client.get(path, headers={**AUTH, "Origin": "http://localhost:5173"})
    assert response.content.startswith(b"\xef\xbb\xbf")
    assert (
        response.headers["content-disposition"]
        == 'attachment; filename="confmind-PTU-2026-registrations.csv"'
    )
    assert "Content-Disposition" in response.headers["access-control-expose-headers"]
    rows = list(csv.reader(io.StringIO(response.text[1:], newline="")))
    assert rows[0] == [
        "签到码",
        "姓名",
        "单位/院系",
        "身份",
        "联系方式",
        "报名状态",
        "报名时间",
        "签到时间",
        "签到方式",
        "核销人",
    ]
    assert {"'" + v for v in values[:-1]} | {values[-1]} <= {row[1] for row in rows[1:]}
    filtered = client.get(path, params={"status": "checked_in", "q": "CF-100"}, headers=AUTH)
    assert filtered.text[1:].splitlines() == [response.text[1:].splitlines()[0], ",".join(rows[-1])]
    assert rows[-1][8] == "qr" and rows[-1][7] and rows[-1][9]


def test_qr(client):
    payload = "CONFMIND:PTU-2026:CF-100002"
    response = client.get(REG + "/cf-100002/qrcode")
    assert response.headers["content-type"] == "image/png"
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-checkin-code"] == "CF-100002"
    data = io.BytesIO(response.content)
    assert data.read(8) == b"\x89PNG\r\n\x1a\n"
    blocks = {}
    for kind in (b"IHDR", b"IDAT", b"IEND"):
        length, tag = struct.unpack(">I4s", data.read(8))
        assert tag == kind
        blocks[tag] = data.read(length)
        assert struct.unpack(">I", data.read(4))[0] == zlib.crc32(tag + blocks[tag])
    assert not blocks[b"IEND"] and not data.read()
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, border=4, box_size=8)
    qr.add_data(payload)
    qr.make(fit=True)
    matrix = qr.get_matrix()
    size = len(matrix) * 8
    assert struct.unpack(">IIBBBBB", blocks[b"IHDR"]) == (size, size, 8, 0, 0, 0, 0)
    assert zlib.decompress(blocks[b"IDAT"]) == b"".join(
        (b"\0" + bytes(0 if x else 255 for x in row for _ in range(8))) * 8 for row in matrix
    )
    for args in [("",), ("x", 0), ("x", 8, -1), ("x", 1.5)]:
        with pytest.raises(ValueError):
            render_qr_png(*args)
    assert client.get(REG + "/CF-999999/qrcode").status_code == 404
    assert client.get(BASE + "/UNKNOWN/registrations/CF-100002/qrcode").status_code == 404
    for invalid in (
        "CONFMIND:OTHER:CF-100002",
        "CONFMIND:PTU-2026",
        "CONFMIND:PTU-2026:",
        payload + ":x",
    ):
        assert client.post(ROOT + "/checkins", json={"checkin_code": invalid}).status_code == 404
    result = client.post(ROOT + "/checkins", json={"checkin_code": payload.lower(), "method": "qr"})
    assert result.status_code == 200 and not result.json()["already_checked_in"]


@pytest.mark.parametrize("mode", ["offline", "cloud", "fallback"])
def test_ai_contacts_hidden_end_to_end(client, monkeypatch, tmp_path, mode):
    contacts = ["12+34-56", "demo+alias@example.invalid", "会务.A+Q"]
    for contact in contacts:
        assert client.post(REG, json={"name": "模拟", "contact": contact}).status_code == 201
    title = "通知 " + contacts[1]
    body = "联系 １２＋３４－５６ 或 会务.a+q"
    assert client.post(
        ROOT + "/announcements", headers=AUTH, json={"title": title, "body": body}
    ).status_code == 201
    if mode != "offline":
        monkeypatch.setenv("CONFMIND_LLM_API_KEY", "test-only")
        reply = "云端 " + " ".join(contacts)
        post = Mock(
            return_value=httpx.Response(
                500 if mode == "fallback" else 200,
                json={"choices": [{"message": {"content": reply}}]},
            )
        )
        monkeypatch.setattr(httpx, "post", post)
    question = "公告 12+34-56 DEMO+alias ＠ example.invalid 会务.\u200bA+Q"
    result = client.post(ROOT + "/ai/ask", json={"question": question}).json()
    if mode != "offline":
        prompt = post.call_args.kwargs["json"]["messages"][1]["content"]
        assert prompt.endswith("公告 [已隐藏] [已隐藏] [已隐藏]")
    assert result["mode"] == ("llm_augmented" if mode == "cloud" else "offline_grounded")
    assert result["fallback_reason"] == ("llm_http_error" if mode == "fallback" else None)
    card = next(c for c in result["source_cards"] if c["title"].startswith("通知 "))
    assert card["title"] == "通知 [已隐藏]" and card["title"] in result["sources"]
    assert card["detail"] == "联系 [已隐藏] 或 [已隐藏]"
    if mode == "cloud":
        assert result["answer"] == "云端 [已隐藏] [已隐藏] [已隐藏]"
    else:
        assert card["title"] in result["answer"] and card["detail"] in result["answer"]
    with db.open_read_connection(tmp_path / "test.db") as conn:
        logged = conn.execute("SELECT question,answer,sources_json FROM ai_messages").fetchone()
    assert logged["question"] == "公告 [已隐藏] [已隐藏] [已隐藏]"
    assert logged["answer"] == result["answer"]
    assert json.loads(logged["sources_json"]) == result["sources"]


def test_ai(client, monkeypatch, tmp_path):
    path = ROOT + "/ai/ask"
    contacts = [r["contact"] for r in client.get(REG, headers=AUTH).json()]
    question = {"question": "哪里签到？议程、资料和公告 " + contacts[0]}
    offline = client.post(path, json=question).json()
    assert offline["mode"] == "offline_grounded" and offline["fallback_reason"] is None
    assert {card["kind"] for card in offline["source_cards"]} == {
        "conference",
        "registration_stats",
        "session",
        "material",
        "announcement",
    }
    monkeypatch.setenv("CONFMIND_LLM_API_KEY", "test-only")
    monkeypatch.setenv("CONFMIND_LLM_BASE_URL", "https://example.invalid/v1/")
    monkeypatch.setenv("CONFMIND_LLM_TIMEOUT", "nan")
    post = Mock(
        return_value=httpx.Response(200, json={"choices": [{"message": {"content": "增强回答"}}]})
    )
    monkeypatch.setattr(httpx, "post", post)
    result = client.post(path, json=question).json()
    assert result["mode"] == "llm_augmented" and result["answer"] == "增强回答"
    assert result["fallback_reason"] is None
    assert post.call_args.args == ("https://example.invalid/v1/chat/completions",)
    assert post.call_args.kwargs["timeout"] == 12.0
    body = json.dumps(post.call_args.kwargs["json"], ensure_ascii=False)
    assert "2026-12-28" in body and "PTU" in body and "签到率" in body
    assert not any(contact in body for contact in contacts)
    failures = [
        (httpx.ReadTimeout("test-only"), "llm_timeout"),
        (httpx.ConnectError("test-only"), "llm_network_error"),
        (httpx.Response(500), "llm_http_error"),
        (httpx.Response(200, text="test-only"), "llm_invalid_response"),
        (httpx.Response(200, json={}), "llm_invalid_response"),
        (
            httpx.Response(200, json={"choices": [{"message": {"content": "  "}}]}),
            "llm_invalid_response",
        ),
    ]
    for failure, reason in failures:
        post.side_effect = [failure]
        assert client.post(path, json=question).json() == dict(offline, fallback_reason=reason)
    with db.open_read_connection(tmp_path / "test.db") as conn:
        assert [r[0] for r in conn.execute("SELECT mode FROM ai_messages ORDER BY id")] == [
            "offline_grounded",
            "llm_augmented",
        ] + ["offline_grounded"] * len(failures)


def test_utf8_auth(tmp_path, monkeypatch):
    monkeypatch.setenv("CONFMIND_ORGANIZER_TOKEN", "会务-测试")
    with TestClient(create_app(tmp_path / "auth.db")) as c:
        token = "会务-测试".encode()
        for headers in (
            [(b"x-organizer-token", token)],
            [(b"authorization", b"Bearer " + token)],
        ):
            assert c.post(VERIFY, headers=headers).status_code == 200


def test_missing_checkin_record_keeps_idempotency(client, tmp_path):
    with db.write_transaction(tmp_path / "test.db") as conn:
        conn.execute("DELETE FROM checkins WHERE registration_id=1")
    result = client.post(ROOT + "/checkins", json={"checkin_code": "CF-100001"}).json()
    assert result["already_checked_in"] and result["checked_in_count"] == 1


def test_stale_registration_blocks_cancel_and_repairs_on_checkin(client, tmp_path):
    with db.write_transaction(tmp_path / "test.db") as conn:
        conn.execute("UPDATE registrations SET status='registered' WHERE id=1")
    assert client.patch(REG + "/1/status", headers=AUTH, json={"status": "cancelled"}).status_code == 409
    result = client.post(ROOT + "/checkins", json={"checkin_code": "CF-100001"}).json()
    assert result["already_checked_in"] and result["registration"]["status"] == "checked_in"


def test_mismatched_checkin_conference_isolated(client, tmp_path):
    assert client.post(BASE, json=CONF, headers=AUTH).status_code == 201
    with db.write_transaction(tmp_path / "test.db") as conn:
        conn.execute("UPDATE checkins SET conference_code='PTU-NEW', operator='other-desk'")
    assert "other-desk" not in client.get(REG + "/export.csv", headers=AUTH).text
    assert client.post(ROOT + "/checkins", json={"checkin_code": "CF-100001"}).status_code == 409


def test_unicode_and_nul_and_long_query(client):
    assert client.post(REG, json={"name": "Émile", "contact": "mock@example.invalid"}).status_code == 201
    assert len(client.get(REG, headers=AUTH, params={"q": "émILE"}).json()) == 1
    assert "Émile" in client.get(REG + "/export.csv", headers=AUTH, params={"q": "émILE"}).text
    assert client.post(ROOT + "/sessions", headers=AUTH, json=dict(SESSION, speaker="Émile")).status_code == 201
    assert len(client.get(ROOT + "/sessions", params={"q": "émILE"}).json()) == 1
    for path in (REG, ROOT + "/sessions"):
        assert client.get(path, headers=AUTH, params={"q": "\x00"}).json() == []
    assert len(client.get(REG + "/export.csv", headers=AUTH, params={"q": "\x00"}).text.splitlines()) == 1
    with TestClient(client.app, raise_server_exceptions=False) as c:
        r = c.get(REG, params={"q": "_" * 26000}, headers=AUTH)
        assert r.status_code in (200, 422), r.status_code


def test_id_bounds_reject_int64_overflow(client):
    huge = 2**63
    with TestClient(client.app, raise_server_exceptions=False) as c:
        assert c.post(f"{ROOT}/materials/{huge}/download").status_code in (404, 422)
        assert c.post(ROOT + "/materials", headers=AUTH, json=dict(MATERIAL, session_id=huge)).status_code in (404, 422)
        assert c.delete(f"{ROOT}/sessions/{huge}", headers=AUTH).status_code in (404, 422)
        assert c.put(f"{ROOT}/sessions/{huge}", headers=AUTH, json=SESSION).status_code in (404, 422)
        assert c.patch(f"{REG}/{huge}/status", headers=AUTH, json={"status": "cancelled"}).status_code in (404, 422)


@pytest.mark.parametrize(
    "contact,variant",
    [
        ("00000000000", "000.0000.0000"),
        ("demo@example.invalid", "DEMO ＠ EXAMPLE.INVALID"),
        ("demo@example.invalid", "DEMO @ EXAMPLE . INVALID"),
        ("demo@example.invalid", "demo\u200b@\u200bexample.invalid"),
    ],
)
def test_llm_contact_redaction_variants(client, monkeypatch, contact, variant):
    assert client.post(REG, json={"name": "模拟", "contact": contact}).status_code == 201
    assert client.post(ROOT + "/announcements", headers=AUTH, json={"title": "模拟", "body": variant}).status_code == 201
    monkeypatch.setenv("CONFMIND_LLM_API_KEY", "dummy")
    post = Mock(return_value=httpx.Response(500))
    monkeypatch.setattr(httpx, "post", post)
    client.post(ROOT + "/ai/ask", json={"question": "公告 " + variant})
    assert variant not in post.call_args.kwargs["json"]["messages"][1]["content"]


@pytest.mark.parametrize("value", ["\u8386\u7530\u5b66\u9662", "\ud800"])
def test_llm_invalid_text_fallback(client, monkeypatch, value):
    monkeypatch.setenv("CONFMIND_LLM_API_KEY", "dummy")
    post = Mock(
        return_value=httpx.Response(
            200, content=json.dumps({"choices": [{"message": {"content": value}}]}).encode()
        )
    )
    monkeypatch.setattr(httpx, "post", post)
    with TestClient(client.app, raise_server_exceptions=False) as c:
        r = c.post(ROOT + "/ai/ask", json={"question": "议程"})
        assert r.status_code == 200
        assert r.json()["fallback_reason"] == "llm_invalid_response"

