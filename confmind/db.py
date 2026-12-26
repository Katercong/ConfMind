"""SQLite WAL 数据访问层、演示数据初始化与离线有据会务问答。"""

from __future__ import annotations

import csv
import io
import json
import random
import secrets
import sqlite3
import time
from contextlib import closing, contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from confmind import schemas as m
from confmind.ai import _redact, answer_question
from confmind.schemas import (
    AiAskResponse,
    AnnouncementItem,
    CheckinMethod,
    CheckinResult,
    ConferenceOverview,
    ConferenceStats,
    ConferenceSummary,
    MaterialItem,
    RegistrationCreate,
    RegistrationItem,
    SessionItem,
)

DEMO_CONFERENCE_CODE = "PTU-2026"


class NotFoundError(LookupError):
    """目标会议或报名记录不存在。"""


class ConflictError(ValueError):
    """重复报名等业务唯一性冲突。"""


def _now_iso() -> str:
    return datetime.now(UTC).astimezone().isoformat(timespec="seconds")


def normalize_checkin_code(raw: str) -> str:
    cleaned = raw.strip().upper().replace(" ", "")
    return cleaned


def get_connection(db_path: str | Path) -> sqlite3.Connection:
    path = Path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, isolation_level=None)
    try:
        conn.row_factory = sqlite3.Row
        conn.create_function("casefold", 1, str.casefold, deterministic=True)
        conn.execute("PRAGMA busy_timeout=5000")
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA foreign_keys=ON")
        return conn
    except BaseException:
        conn.close()
        raise


@contextmanager
def open_read_connection(db_path: str | Path):
    conn = get_connection(db_path)
    try:
        conn.execute("BEGIN")
        yield conn
    finally:
        conn.close()


@contextmanager
def write_transaction(db_path: str | Path):
    # 只在取得写锁前重试，避免重复执行业务操作。
    for attempt in range(4):
        acquired = False
        try:
            with closing(get_connection(db_path)) as conn:
                try:
                    conn.execute("BEGIN IMMEDIATE")
                    acquired = True
                    yield conn
                    conn.execute("COMMIT")
                    return
                finally:
                    if conn.in_transaction:
                        conn.execute("ROLLBACK")
        except sqlite3.OperationalError as exc:
            if (
                acquired
                or attempt == 3
                or not any(x in str(exc).lower() for x in ("busy", "locked"))
            ):
                raise
            time.sleep(random.uniform(0.01, 0.05) * (attempt + 1))


def init_db(db_path: str | Path) -> None:
    with closing(get_connection(db_path)) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS conferences (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                code TEXT NOT NULL UNIQUE,
                title TEXT NOT NULL,
                subtitle TEXT NOT NULL DEFAULT '',
                venue TEXT NOT NULL,
                start_date TEXT NOT NULL,
                end_date TEXT NOT NULL,
                organizer TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'upcoming',
                is_demo INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                conference_code TEXT NOT NULL,
                title TEXT NOT NULL,
                speaker TEXT NOT NULL,
                affiliation TEXT NOT NULL DEFAULT '',
                track TEXT NOT NULL DEFAULT '主会场',
                room TEXT NOT NULL,
                start_time TEXT NOT NULL,
                end_time TEXT NOT NULL,
                abstract TEXT NOT NULL DEFAULT '',
                sort_order INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY (conference_code) REFERENCES conferences(code) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS registrations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                conference_code TEXT NOT NULL,
                name TEXT NOT NULL,
                organization TEXT NOT NULL DEFAULT '',
                role TEXT NOT NULL DEFAULT '参会代表',
                contact TEXT NOT NULL,
                checkin_code TEXT NOT NULL UNIQUE,
                status TEXT NOT NULL DEFAULT 'registered'
                    CHECK (status IN ('registered', 'checked_in', 'cancelled')),
                created_at TEXT NOT NULL,
                UNIQUE (conference_code, contact),
                FOREIGN KEY (conference_code) REFERENCES conferences(code) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS registration_audits (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                registration_id INTEGER NOT NULL REFERENCES registrations(id) ON DELETE CASCADE,
                conference_code TEXT NOT NULL REFERENCES conferences(code) ON DELETE CASCADE,
                from_status TEXT NOT NULL,
                to_status TEXT NOT NULL,
                reason TEXT NOT NULL,
                operator TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS checkins (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                registration_id INTEGER NOT NULL UNIQUE,
                conference_code TEXT NOT NULL,
                method TEXT NOT NULL CHECK (method IN ('qr', 'code', 'manual')),
                operator TEXT NOT NULL,
                checked_in_at TEXT NOT NULL,
                FOREIGN KEY (registration_id) REFERENCES registrations(id) ON DELETE CASCADE,
                FOREIGN KEY (conference_code) REFERENCES conferences(code) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS materials (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                conference_code TEXT NOT NULL,
                session_id INTEGER,
                title TEXT NOT NULL,
                category TEXT NOT NULL CHECK (category IN ('slides', 'handbook', 'poster', 'paper')),
                file_url TEXT NOT NULL,
                file_size TEXT NOT NULL DEFAULT '',
                summary TEXT NOT NULL DEFAULT '',
                download_count INTEGER NOT NULL DEFAULT 0,
                published_at TEXT NOT NULL,
                FOREIGN KEY (conference_code) REFERENCES conferences(code) ON DELETE CASCADE,
                FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE SET NULL
            );

            CREATE TABLE IF NOT EXISTS announcements (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                conference_code TEXT NOT NULL,
                title TEXT NOT NULL,
                body TEXT NOT NULL,
                level TEXT NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'important')),
                published_at TEXT NOT NULL,
                FOREIGN KEY (conference_code) REFERENCES conferences(code) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS ai_messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                conference_code TEXT NOT NULL,
                role TEXT NOT NULL DEFAULT 'user',
                question TEXT NOT NULL,
                answer TEXT NOT NULL,
                sources_json TEXT NOT NULL,
                mode TEXT NOT NULL DEFAULT 'offline_grounded',
                created_at TEXT NOT NULL,
                FOREIGN KEY (conference_code) REFERENCES conferences(code) ON DELETE CASCADE
            );
            """
        )


def seed_demo_conference(db_path: str | Path) -> None:
    """幂等写入虚构演示会议 PTU-2026（所有数据均为模拟演示数据）。"""
    with write_transaction(db_path) as conn:
        exists = conn.execute(
            "SELECT 1 FROM conferences WHERE code = ?", (DEMO_CONFERENCE_CODE,)
        ).fetchone()
        if exists:
            return

        now = _now_iso()
        conn.execute(
            """
            INSERT INTO conferences
                (code, title, subtitle, venue, start_date, end_date, organizer, status, is_demo, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
            """,
            (
                DEMO_CONFERENCE_CODE,
                "2026 PTU 人工智能与软件工程学术研讨会",
                "模拟演示会议 · 报名注册、议程发布、电子签到与资料分发全流程样板",
                "PTU 紫霄学术报告厅",
                "2026-12-28",
                "2026-12-29",
                "PTU 计算机与大数据学院（演示）",
                "ongoing",
                now,
            ),
        )

        session_rows = [
            (
                DEMO_CONFERENCE_CODE,
                "开幕式与主旨报告：AI 辅助软件工程的校园实践",
                "陈明远（虚构）",
                "PTU 人工智能研究中心",
                "主会场",
                "紫霄学术报告厅 A101",
                "2026-12-28 09:00",
                "2026-12-28 10:15",
                "探讨需求分析、契约测试与工程规范在 AI 辅助开发中的落地经验。",
                1,
            ),
            (
                DEMO_CONFERENCE_CODE,
                "专题报告：多智能体协同与高校数据治理",
                "林雅琪（虚构）",
                "海峡软件工程实验室",
                "AI 与数据",
                "紫霄学术报告厅 A101",
                "2026-12-28 10:30",
                "2026-12-28 11:45",
                "分享面向教务与科研场景的可追溯知识检索及安全隔离实践。",
                2,
            ),
            (
                DEMO_CONFERENCE_CODE,
                "分论坛 A：轻量化双端应用架构与离线可用性",
                "陆景行（虚构）",
                "PTU 计算机与大数据学院",
                "软件架构",
                "信息楼 B204 研讨室",
                "2026-12-28 14:00",
                "2026-12-28 15:30",
                "结合 Web 工作台与微信小程序，讲解状态同步、幂等核销与断网兜底设计。",
                3,
            ),
            (
                DEMO_CONFERENCE_CODE,
                "青年学者海报交流与闭幕总结",
                "沈清晏（虚构）",
                "会务学术委员会",
                "海报交流",
                "紫霄学术报告厅中庭",
                "2026-12-28 16:00",
                "2026-12-28 17:30",
                "优秀海报展示、现场问答与优秀报告证书颁发（模拟流程）。",
                4,
            ),
        ]
        conn.executemany(
            """
            INSERT INTO sessions
                (conference_code, title, speaker, affiliation, track, room, start_time, end_time, abstract, sort_order)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            session_rows,
        )

        first_session_id = conn.execute(
            "SELECT id FROM sessions WHERE conference_code = ? ORDER BY sort_order LIMIT 1",
            (DEMO_CONFERENCE_CODE,),
        ).fetchone()["id"]
        second_session_id = conn.execute(
            "SELECT id FROM sessions WHERE conference_code = ? ORDER BY sort_order LIMIT 1 OFFSET 1",
            (DEMO_CONFERENCE_CODE,),
        ).fetchone()["id"]

        reg_rows = [
            (
                DEMO_CONFERENCE_CODE,
                "林知远",
                "PTU 计算机科学系（虚构）",
                "特邀参会",
                "lin.zhiyuan@demo.ptu.edu",
                "CF-100001",
                "checked_in",
                now,
            ),
            (
                DEMO_CONFERENCE_CODE,
                "苏清禾",
                "PTU 数据科学系（虚构）",
                "论文作者",
                "su.qinghe@demo.ptu.edu",
                "CF-100002",
                "registered",
                now,
            ),
            (
                DEMO_CONFERENCE_CODE,
                "周砚白",
                "PTU 软件工程系（虚构）",
                "参会学生",
                "zhou.yanbai@demo.ptu.edu",
                "CF-100003",
                "registered",
                now,
            ),
        ]
        conn.executemany(
            """
            INSERT INTO registrations
                (conference_code, name, organization, role, contact, checkin_code, status, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            reg_rows,
        )

        first_reg_id = conn.execute(
            "SELECT id FROM registrations WHERE checkin_code = 'CF-100001'"
        ).fetchone()["id"]
        conn.execute(
            """
            INSERT INTO checkins (registration_id, conference_code, method, operator, checked_in_at)
            VALUES (?, ?, 'qr', '紫霄前厅签到台', ?)
            """,
            (first_reg_id, DEMO_CONFERENCE_CODE, now),
        )

        material_rows = [
            (
                DEMO_CONFERENCE_CODE,
                None,
                "2026 研讨会参会手册与交通指引（模拟）",
                "handbook",
                "/materials/ptu-2026-handbook.pdf",
                "2.4 MB",
                "涵盖会场分布、签到时间（08:15–08:55）、Wi-Fi 与餐饮说明。",
                18,
                now,
            ),
            (
                DEMO_CONFERENCE_CODE,
                first_session_id,
                "主旨报告讲义：AI 辅助软件工程的校园实践",
                "slides",
                "/materials/keynote-ai-se.pdf",
                "4.8 MB",
                "主旨演讲 PPT 脱敏示例稿，含工程协作流程图与检查清单。",
                32,
                now,
            ),
            (
                DEMO_CONFERENCE_CODE,
                second_session_id,
                "高校多智能体数据治理白皮书（节选）",
                "paper",
                "/materials/data-governance-digest.pdf",
                "1.6 MB",
                "整理模拟案例中的权限边界、来源标注与审校流程参考。",
                11,
                now,
            ),
        ]
        conn.executemany(
            """
            INSERT INTO materials
                (conference_code, session_id, title, category, file_url, file_size, summary, download_count, published_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            material_rows,
        )

        announcement_rows = [
            (
                DEMO_CONFERENCE_CODE,
                "签到接待须知（模拟公告）",
                "请于 12 月 28 日 08:15 起在 PTU 紫霄学术报告厅前厅出示电子签到码（如 CF-100002）完成核销签到，支持重复核销防误操作。",
                "important",
                now,
            ),
            (
                DEMO_CONFERENCE_CODE,
                "分论坛 A 场地指引",
                "下午 14:00 分论坛 A 设在信息楼 B204 研讨室，会议手册与报告讲义已上线「会议资料」板块，可免建群直接查阅。",
                "info",
                now,
            ),
        ]
        conn.executemany(
            """
            INSERT INTO announcements (conference_code, title, body, level, published_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            announcement_rows,
        )


def _compute_stats(conn: sqlite3.Connection, code: str) -> ConferenceStats:
    reg_total = conn.execute(
        "SELECT COUNT(*) FROM registrations WHERE conference_code = ? AND status != 'cancelled'",
        (code,),
    ).fetchone()[0]
    checked_in = conn.execute(
        "SELECT COUNT(*) FROM registrations WHERE conference_code = ? AND status = 'checked_in'",
        (code,),
    ).fetchone()[0]
    sessions = conn.execute(
        "SELECT COUNT(*) FROM sessions WHERE conference_code = ?",
        (code,),
    ).fetchone()[0]
    materials = conn.execute(
        "SELECT COUNT(*) FROM materials WHERE conference_code = ?",
        (code,),
    ).fetchone()[0]
    announcements = conn.execute(
        "SELECT COUNT(*) FROM announcements WHERE conference_code = ?",
        (code,),
    ).fetchone()[0]
    rate = round((checked_in / reg_total) * 100, 1) if reg_total > 0 else 0.0
    return ConferenceStats(
        registration_count=reg_total,
        checked_in_count=checked_in,
        session_count=sessions,
        material_count=materials,
        announcement_count=announcements,
        checkin_rate=rate,
    )


def _conference_row_to_summary(conn: sqlite3.Connection, row: sqlite3.Row) -> ConferenceSummary:
    return ConferenceSummary(
        id=row["id"],
        code=row["code"],
        title=row["title"],
        subtitle=row["subtitle"],
        venue=row["venue"],
        start_date=row["start_date"],
        end_date=row["end_date"],
        organizer=row["organizer"],
        status=row["status"],
        is_demo=bool(row["is_demo"]),
        stats=_compute_stats(conn, row["code"]),
    )


def _ensure_conference_exists(conn: sqlite3.Connection, code: str) -> sqlite3.Row:
    row = conn.execute("SELECT * FROM conferences WHERE code = ?", (code,)).fetchone()
    if not row:
        raise NotFoundError(f"未找到会议：{code}")
    return row


def list_conferences(db_path: str | Path) -> list[ConferenceSummary]:
    with open_read_connection(db_path) as conn:
        rows = conn.execute(
            "SELECT * FROM conferences ORDER BY start_date DESC, id DESC"
        ).fetchall()
        return [_conference_row_to_summary(conn, row) for row in rows]


def _row_to_registration(row: sqlite3.Row) -> RegistrationItem:
    return RegistrationItem(
        id=row["id"],
        conference_code=row["conference_code"],
        name=row["name"],
        organization=row["organization"],
        role=row["role"],
        contact=row["contact"],
        checkin_code=row["checkin_code"],
        status=row["status"],
        created_at=row["created_at"],
        checked_in_at=row["checked_in_at"],
    )


def get_conference_overview(db_path: str | Path, code: str) -> ConferenceOverview:
    with open_read_connection(db_path) as conn:
        conf_row = _ensure_conference_exists(conn, code)
        sessions = [
            SessionItem(**dict(r))
            for r in conn.execute(
                "SELECT * FROM sessions WHERE conference_code = ? ORDER BY sort_order, start_time, id",
                (code,),
            ).fetchall()
        ]
        reg_rows = conn.execute(_REG_SQL + " ORDER BY r.id DESC", (code,))
        registrations = [m.PublicRegistrationOut(**dict(r)) for r in reg_rows]
        materials = [
            MaterialItem(**dict(r))
            for r in conn.execute(
                "SELECT * FROM materials WHERE conference_code = ? ORDER BY id DESC",
                (code,),
            ).fetchall()
        ]
        announcements = [
            AnnouncementItem(**dict(r))
            for r in conn.execute(
                "SELECT * FROM announcements WHERE conference_code = ? ORDER BY id DESC",
                (code,),
            ).fetchall()
        ]
        return ConferenceOverview(
            conference=_conference_row_to_summary(conn, conf_row),
            sessions=sessions,
            registrations=registrations,
            materials=materials,
            announcements=announcements,
        )


def create_registration(
    db_path: str | Path, code: str, payload: RegistrationCreate
) -> RegistrationItem:
    name = payload.name.strip()
    contact = payload.contact.strip()
    organization = payload.organization.strip()
    role = payload.role.strip() or "参会代表"

    with write_transaction(db_path) as conn:
        _ensure_conference_exists(conn, code)
        existing = conn.execute(
            "SELECT checkin_code FROM registrations WHERE conference_code = ? AND contact = ?",
            (code, contact),
        ).fetchone()
        if existing:
            raise ConflictError(
                f"该联系方式已完成报名，请勿重复提交（已有签到码：{existing['checkin_code']}）"
            )

        for _ in range(20):
            candidate = f"CF-{secrets.randbelow(899999) + 100000}"
            row = conn.execute(
                """
                INSERT INTO registrations
                    (conference_code,name,organization,role,contact,checkin_code,created_at)
                VALUES (?,?,?,?,?,?,?)
                ON CONFLICT(checkin_code) DO NOTHING RETURNING *
                """,
                (code, name, organization, role, contact, candidate, _now_iso()),
            ).fetchone()
            if row:
                return RegistrationItem(**dict(row))
        raise ConflictError("生成唯一签到码失败，请重试。")


def parse_checkin_qr_or_code(expected_conference_code: str, raw: str) -> str:
    raw = raw.strip()
    if raw.upper().startswith("CONFMIND:"):
        fields = raw.split(":")
        if (
            len(fields) != 3
            or fields[1].upper() != expected_conference_code.upper()
            or not fields[2].strip()
        ):
            raise NotFoundError("二维码格式错误或不属于本会议")
        raw = fields[2]
    return normalize_checkin_code(raw)


_REG_SQL = """
SELECT r.*, c.checked_in_at,c.method,c.operator FROM registrations r
LEFT JOIN checkins c ON c.registration_id=r.id AND c.conference_code=r.conference_code
WHERE r.conference_code=?
"""


def _active_registration(conn, code, raw):
    normalized = parse_checkin_qr_or_code(code, raw)
    row = conn.execute(_REG_SQL + " AND r.checkin_code=?", (code, normalized)).fetchone()
    if not row:
        raise NotFoundError("未找到签到码对应的报名记录")
    if row["status"] == "cancelled":
        raise ConflictError("报名已取消，无法核销")
    return row


def get_registration_by_checkin_code(db_path, code, checkin_code) -> RegistrationItem:
    with open_read_connection(db_path) as conn:
        return _row_to_registration(_active_registration(conn, code, checkin_code))


def perform_checkin(
    db_path: str | Path,
    code: str,
    checkin_code: str,
    method: CheckinMethod = "code",
    operator: str = "会务签到台",
) -> CheckinResult:
    with write_transaction(db_path) as conn:
        reg = _active_registration(conn, code, checkin_code)
        already = reg["status"] == "checked_in" or reg["checked_in_at"] is not None
        if reg["checked_in_at"] is None:
            try:
                conn.execute(
                    """
                    INSERT INTO checkins(registration_id,conference_code,method,operator,checked_in_at)
                    VALUES (?,?,?,?,?)""",
                    (reg["id"], code, method, operator.strip() or "会务签到台", _now_iso()),
                )
            except sqlite3.IntegrityError:
                if not conn.execute(
                    "SELECT 1 FROM checkins WHERE registration_id=? AND conference_code=?",
                    (reg["id"], code),
                ).fetchone():
                    raise ConflictError("签到记录异常，请联系会务组核实") from None
                already = True
        if reg["status"] != "checked_in":
            conn.execute(
                "UPDATE registrations SET status='checked_in' WHERE id=? AND conference_code=?",
                (reg["id"], code),
            )
        if reg["checked_in_at"] is None or reg["status"] != "checked_in":
            reg = _active_registration(conn, code, checkin_code)
        stats = _compute_stats(conn, code)
        return CheckinResult(
            already_checked_in=already,
            message=f"{reg['name']} 已于 {reg['checked_in_at']} 完成签到，本次未重复计数。"
            if already
            else f"{reg['name']} 签到成功！欢迎参加本场学术会议。",
            registration=m.PublicRegistrationOut(**dict(reg)),
            method=reg["method"],
            operator=reg["operator"],
            checked_in_at=reg["checked_in_at"],
            checked_in_count=stats.checked_in_count,
            registration_count=stats.registration_count,
        )


def list_materials(db_path: str | Path, code: str) -> list[MaterialItem]:
    with open_read_connection(db_path) as conn:
        _ensure_conference_exists(conn, code)
        rows = conn.execute(
            "SELECT * FROM materials WHERE conference_code = ? ORDER BY id DESC", (code,)
        ).fetchall()
        return [MaterialItem(**dict(r)) for r in rows]


def inspect_row_dict(row: sqlite3.Row) -> dict[str, Any]:
    return dict(row)


def create_conference(db_path, payload: m.ConferenceCreate) -> ConferenceSummary:
    with write_transaction(db_path) as conn:
        row = conn.execute(
            """
            INSERT INTO conferences(code,title,subtitle,venue,start_date,end_date,organizer,status,is_demo,created_at)
            VALUES (:code,:title,:subtitle,:venue,:start_date,:end_date,:organizer,:status,:is_demo,:now)
            ON CONFLICT(code) DO NOTHING RETURNING *
        """,
            dict(payload.model_dump(), now=_now_iso()),
        ).fetchone()
        if not row:
            raise ConflictError("会议码已存在")
        return _conference_row_to_summary(conn, row)


def _search(columns, q, params):
    if not q:
        return ""
    folded = q.casefold()
    if "\x00" in folded or len(folded) > 1000:
        params.extend([folded] * len(columns))
        return " AND (" + " OR ".join(f"instr(casefold({col}), ?)" for col in columns) + ")"
    escaped = folded.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    params.extend([f"%{escaped}%"] * len(columns))
    return " AND (" + " OR ".join(f"casefold({col}) LIKE ? ESCAPE '\\'" for col in columns) + ")"


def list_sessions(db_path, code, track=None, q=None) -> list[SessionItem]:
    with open_read_connection(db_path) as conn:
        _ensure_conference_exists(conn, code)
        sql = "SELECT * FROM sessions WHERE conference_code=?"
        params = [code]
        if track:
            sql += " AND track=?"
            params.append(track)
        sql += _search(["title", "speaker", "affiliation", "room", "abstract"], q, params)
        return [
            SessionItem(**dict(row))
            for row in conn.execute(sql + " ORDER BY sort_order,start_time,id", params)
        ]


def create_session(db_path, code, payload: m.SessionCreate) -> SessionItem:
    with write_transaction(db_path) as conn:
        _ensure_conference_exists(conn, code)
        row = conn.execute(
            """
            INSERT INTO sessions(conference_code,title,speaker,affiliation,track,room,start_time,end_time,abstract,sort_order)
            VALUES (:code,:title,:speaker,:affiliation,:track,:room,:start_time,:end_time,:abstract,:sort_order)
            RETURNING *
        """,
            dict(payload.model_dump(), code=code),
        ).fetchone()
        return SessionItem(**dict(row))


def update_session(db_path, code, session_id, payload: m.SessionUpdate) -> SessionItem:
    with write_transaction(db_path) as conn:
        row = conn.execute(
            """
            UPDATE sessions SET title=:title,speaker=:speaker,affiliation=:affiliation,
            track=:track,room=:room,start_time=:start_time,end_time=:end_time,
            abstract=:abstract,sort_order=:sort_order WHERE id=:id AND conference_code=:code RETURNING *
        """,
            dict(payload.model_dump(), id=session_id, code=code),
        ).fetchone()
        if not row:
            raise NotFoundError("未找到议程")
        return SessionItem(**dict(row))


def delete_session(db_path, code, session_id) -> m.DeleteResponse:
    with write_transaction(db_path) as conn:
        if not conn.execute(
            "DELETE FROM sessions WHERE id=? AND conference_code=?", (session_id, code)
        ).rowcount:
            raise NotFoundError("未找到议程")
        return m.DeleteResponse(id=session_id)


def _registrations(conn, code, status, q):
    _ensure_conference_exists(conn, code)
    sql = _REG_SQL
    params = [code]
    if status:
        sql += " AND r.status=?"
        params.append(status)
    sql += _search(["r.name", "r.organization", "r.role", "r.contact", "r.checkin_code"], q, params)
    return conn.execute(sql + " ORDER BY r.id DESC", params)


def list_registrations(db_path, code, status=None, q=None) -> list[RegistrationItem]:
    with open_read_connection(db_path) as conn:
        return [_row_to_registration(row) for row in _registrations(conn, code, status, q)]


def _csv_cell(value):
    if value and (
        value.startswith(("\t", "\r")) or value.lstrip().startswith(("=", "+", "-", "@"))
    ):
        return "'" + value
    return value


def export_registrations_csv(db_path, code, status=None, q=None) -> str:
    output = io.StringIO(newline="")
    output.write("\ufeff")
    writer = csv.writer(output)
    writer.writerow(
        [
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
    )
    columns = (
        "checkin_code",
        "name",
        "organization",
        "role",
        "contact",
        "status",
        "created_at",
        "checked_in_at",
        "method",
        "operator",
    )
    with open_read_connection(db_path) as conn:
        for row in _registrations(conn, code, status, q):
            writer.writerow(_csv_cell(row[key]) for key in columns)
    return output.getvalue()


def update_registration_status(
    db_path, code, registration_id, payload: m.RegistrationStatusUpdate
) -> m.RegistrationStatusResult:
    with write_transaction(db_path) as conn:
        row = conn.execute(_REG_SQL + " AND r.id=?", (code, registration_id)).fetchone()
        if not row:
            raise NotFoundError("未找到报名记录")
        registration = _row_to_registration(row)
        previous = registration.status
        if previous == "checked_in" or registration.checked_in_at is not None:
            raise ConflictError("已签到的报名不能更改状态")
        now = _now_iso()
        changed = previous != payload.status
        if changed:
            conn.execute(
                "UPDATE registrations SET status=? WHERE id=? AND conference_code=?",
                (payload.status, registration_id, code),
            )
            conn.execute(
                """
                INSERT INTO registration_audits(registration_id,conference_code,from_status,to_status,reason,operator,created_at)
                VALUES (?,?,?,?,?,?,?)
            """,
                (
                    registration_id,
                    code,
                    previous,
                    payload.status,
                    payload.reason,
                    payload.operator,
                    now,
                ),
            )
            registration.status = payload.status
        return m.RegistrationStatusResult(
            **payload.model_dump(),
            registration=registration,
            previous_status=previous,
            changed=changed,
            updated_at=now,
        )


def create_material(db_path, code, payload: m.MaterialCreate) -> MaterialItem:
    with write_transaction(db_path) as conn:
        _ensure_conference_exists(conn, code)
        if (
            payload.session_id is not None
            and not conn.execute(
                "SELECT 1 FROM sessions WHERE id=? AND conference_code=?",
                (payload.session_id, code),
            ).fetchone()
        ):
            raise NotFoundError("未找到议程")
        row = conn.execute(
            """
            INSERT INTO materials(conference_code,session_id,title,category,file_url,file_size,summary,published_at)
            VALUES (:code,:session_id,:title,:category,:file_url,:file_size,:summary,:now) RETURNING *
        """,
            dict(payload.model_dump(), code=code, now=_now_iso()),
        ).fetchone()
        return MaterialItem(**dict(row))


def increment_material_download(db_path, code, material_id) -> MaterialItem:
    with write_transaction(db_path) as conn:
        row = conn.execute(
            """
            UPDATE materials SET download_count = download_count + 1
            WHERE id = ? AND conference_code = ? RETURNING *
        """,
            (material_id, code),
        ).fetchone()
        if not row:
            raise NotFoundError("未找到资料")
        return MaterialItem(**dict(row))


def list_announcements(db_path, code) -> list[m.AnnouncementItem]:
    with open_read_connection(db_path) as conn:
        _ensure_conference_exists(conn, code)
        return [
            AnnouncementItem(**dict(row))
            for row in conn.execute(
                "SELECT * FROM announcements WHERE conference_code=? ORDER BY id DESC", (code,)
            )
        ]


def create_announcement(db_path, code, payload: m.AnnouncementCreate) -> AnnouncementItem:
    with write_transaction(db_path) as conn:
        _ensure_conference_exists(conn, code)
        row = conn.execute(
            """
            INSERT INTO announcements(conference_code,title,body,level,published_at)
            VALUES (:code,:title,:body,:level,:now) RETURNING *
        """,
            dict(payload.model_dump(), code=code, now=_now_iso()),
        ).fetchone()
        return AnnouncementItem(**dict(row))


def answer_conference_question(db_path: str | Path, code: str, question: str) -> AiAskResponse:
    q = question.strip()
    overview = get_conference_overview(db_path, code)
    with open_read_connection(db_path) as conn:
        contacts = [
            row["contact"]
            for row in conn.execute(
                "SELECT contact FROM registrations WHERE conference_code=? "
                "ORDER BY length(contact) DESC",
                (code,),
            )
        ]
    result = answer_question(overview, q, contacts)
    with write_transaction(db_path) as conn:
        conn.execute(
            """
            INSERT INTO ai_messages(conference_code,question,answer,sources_json,mode,created_at)
            VALUES (?,?,?,?,?,?)
        """,
            (
                code,
                _redact(q, contacts),
                result.answer,
                json.dumps(result.sources, ensure_ascii=False),
                result.mode,
                _now_iso(),
            ),
        )
    return result
