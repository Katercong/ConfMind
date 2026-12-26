"""ConfMind v0.1 脚手架核心接口与 PTU 合规回归测试。"""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from confmind.api import create_app

ROOT_DIR = Path(__file__).resolve().parent.parent
FORBIDDEN_SCHOOL_NAME = "\u8386\u7530\u5b66\u9662"  # Avoid embedding literal in test source.


def _make_client(tmp_path: Path) -> TestClient:
    app = create_app(db_path=tmp_path / "test_confmind.db")
    return TestClient(app)


def test_health_and_demo_conference_overview(tmp_path: Path) -> None:
    client = _make_client(tmp_path)

    health = client.get("/api/v1/health")
    assert health.status_code == 200
    assert health.json() == {"status": "ok", "service": "confmind", "version": "0.1.0"}

    conferences = client.get("/api/v1/conferences")
    assert conferences.status_code == 200
    assert any(c["code"] == "PTU-2026" for c in conferences.json())

    overview = client.get("/api/v1/conferences/PTU-2026/overview")
    assert overview.status_code == 200
    data = overview.json()
    assert data["conference"]["is_demo"] is True
    assert len(data["sessions"]) == 4
    assert len(data["registrations"]) == 3
    assert len(data["materials"]) == 3
    assert len(data["announcements"]) == 2
    assert data["conference"]["stats"]["registration_count"] == 3
    assert data["conference"]["stats"]["checked_in_count"] == 1

    missing = client.get("/api/v1/conferences/UNKNOWN-999/overview")
    assert missing.status_code == 404


def test_registration_and_duplicate_conflict(tmp_path: Path) -> None:
    client = _make_client(tmp_path)

    payload = {
        "name": "陆星河",
        "organization": "PTU 数学与统计学院（虚构）",
        "role": "参会教师",
        "contact": "lu.xinghe@demo.ptu.edu",
    }
    created = client.post("/api/v1/conferences/PTU-2026/registrations", json=payload)
    assert created.status_code == 201
    reg = created.json()
    assert reg["checkin_code"].startswith("CF-")
    assert reg["status"] == "registered"

    duplicate = client.post("/api/v1/conferences/PTU-2026/registrations", json=payload)
    assert duplicate.status_code == 409
    assert reg["checkin_code"] in duplicate.json()["detail"]

    overview = client.get("/api/v1/conferences/PTU-2026/overview").json()
    assert overview["conference"]["stats"]["registration_count"] == 4


def test_checkin_is_idempotent(tmp_path: Path) -> None:
    client = _make_client(tmp_path)

    reg_resp = client.post(
        "/api/v1/conferences/PTU-2026/registrations",
        json={
            "name": "江月白",
            "organization": "PTU 计算机与大数据学院（虚构）",
            "role": "参会学生",
            "contact": "jiang.yuebai@demo.ptu.edu",
        },
    )
    assert reg_resp.status_code == 201
    checkin_code = reg_resp.json()["checkin_code"]

    first = client.post(
        "/api/v1/conferences/PTU-2026/checkins",
        json={"checkin_code": checkin_code.lower(), "method": "code", "operator": "测试签到台"},
    )
    assert first.status_code == 200
    body1 = first.json()
    assert body1["already_checked_in"] is False
    assert body1["checked_in_count"] == 2
    assert body1["registration"]["status"] == "checked_in"

    second = client.post(
        "/api/v1/conferences/PTU-2026/checkins",
        json={"checkin_code": checkin_code, "method": "qr", "operator": "重复扫码测试"},
    )
    assert second.status_code == 200
    body2 = second.json()
    assert body2["already_checked_in"] is True
    assert body2["checked_in_count"] == 2

    invalid = client.post(
        "/api/v1/conferences/PTU-2026/checkins",
        json={"checkin_code": "CF-999999"},
    )
    assert invalid.status_code == 404


def test_materials_and_offline_ai_qa(tmp_path: Path) -> None:
    client = _make_client(tmp_path)

    materials = client.get("/api/v1/conferences/PTU-2026/materials")
    assert materials.status_code == 200
    assert len(materials.json()) == 3

    for question in ("今天有哪些议程安排？", "在哪里签到和核销？", "有哪些会议资料可以下载？"):
        resp = client.post("/api/v1/conferences/PTU-2026/ai/ask", json={"question": question})
        assert resp.status_code == 200
        body = resp.json()
        assert body["mode"] == "offline_grounded"
        assert len(body["answer"]) > 10
        assert len(body["sources"]) >= 1


def test_ptu_school_name_compliance(tmp_path: Path) -> None:
    targets: list[Path] = []
    targets.extend((ROOT_DIR / "confmind").rglob("*.py"))
    targets.append(ROOT_DIR / "README.md")
    if (ROOT_DIR / "frontend" / "index.html").is_file():
        targets.append(ROOT_DIR / "frontend" / "index.html")
    if (ROOT_DIR / "frontend" / "src").is_dir():
        targets.extend(
            p
            for p in (ROOT_DIR / "frontend" / "src").rglob("*")
            if p.suffix in {".ts", ".tsx", ".css", ".js", ".jsx", ".html"}
        )
    if (ROOT_DIR / "miniprogram" / "src").is_dir():
        targets.extend(
            p
            for p in (ROOT_DIR / "miniprogram" / "src").rglob("*")
            if p.suffix in {".ts", ".vue", ".css", ".js", ".json"}
        )

    offenders: list[str] = []
    for path in targets:
        text = path.read_text(encoding="utf-8", errors="ignore")
        if FORBIDDEN_SCHOOL_NAME in text:
            offenders.append(str(path.relative_to(ROOT_DIR)))

    assert offenders == [], f"检测到禁用校名残留，请统一改为 PTU: {offenders}"

    client = _make_client(tmp_path)
    overview_text = client.get("/api/v1/conferences/PTU-2026/overview").text
    assert FORBIDDEN_SCHOOL_NAME not in overview_text
