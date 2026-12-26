"""SQLite WAL 数据访问层、演示数据初始化与离线有据会务问答。"""

from __future__ import annotations

import json
import secrets
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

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
    conn = sqlite3.connect(str(path), timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    conn.execute("PRAGMA busy_timeout=5000;")
    return conn


def init_db(db_path: str | Path) -> None:
    with get_connection(db_path) as conn:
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
    with get_connection(db_path) as conn:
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


def _conference_row_to_summary(
    conn: sqlite3.Connection, row: sqlite3.Row
) -> ConferenceSummary:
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
    with get_connection(db_path) as conn:
        rows = conn.execute("SELECT * FROM conferences ORDER BY start_date DESC, id DESC").fetchall()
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
    with get_connection(db_path) as conn:
        conf_row = _ensure_conference_exists(conn, code)
        sessions = [
            SessionItem(**dict(r))
            for r in conn.execute(
                "SELECT * FROM sessions WHERE conference_code = ? ORDER BY sort_order, start_time",
                (code,),
            ).fetchall()
        ]
        reg_rows = conn.execute(
            """
            SELECT r.*, c.checked_in_at
            FROM registrations r
            LEFT JOIN checkins c ON c.registration_id = r.id
            WHERE r.conference_code = ?
            ORDER BY r.id DESC
            """,
            (code,),
        ).fetchall()
        registrations = [_row_to_registration(r) for r in reg_rows]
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


def _generate_unique_checkin_code(conn: sqlite3.Connection) -> str:
    for _ in range(20):
        candidate = f"CF-{secrets.randbelow(900000) + 100000}"
        taken = conn.execute(
            "SELECT 1 FROM registrations WHERE checkin_code = ?", (candidate,)
        ).fetchone()
        if not taken:
            return candidate
    raise RuntimeError("生成唯一签到码失败，请重试。")


def create_registration(
    db_path: str | Path, code: str, payload: RegistrationCreate
) -> RegistrationItem:
    name = payload.name.strip()
    contact = payload.contact.strip()
    organization = payload.organization.strip()
    role = payload.role.strip() or "参会代表"

    with get_connection(db_path) as conn:
        _ensure_conference_exists(conn, code)
        existing = conn.execute(
            "SELECT checkin_code FROM registrations WHERE conference_code = ? AND contact = ?",
            (code, contact),
        ).fetchone()
        if existing:
            raise ConflictError(
                f"该联系方式已完成报名，请勿重复提交（已有签到码：{existing['checkin_code']}）"
            )

        checkin_code = _generate_unique_checkin_code(conn)
        now = _now_iso()
        try:
            cur = conn.execute(
                """
                INSERT INTO registrations
                    (conference_code, name, organization, role, contact, checkin_code, status, created_at)
                VALUES (?, ?, ?, ?, ?, ?, 'registered', ?)
                """,
                (code, name, organization, role, contact, checkin_code, now),
            )
        except sqlite3.IntegrityError as exc:
            raise ConflictError("该联系方式已报名，请刷新后查看签到码。") from exc

        row = conn.execute(
            """
            SELECT r.*, c.checked_in_at
            FROM registrations r
            LEFT JOIN checkins c ON c.registration_id = r.id
            WHERE r.id = ?
            """,
            (cur.lastrowid,),
        ).fetchone()
        return _row_to_registration(row)


def perform_checkin(
    db_path: str | Path,
    code: str,
    checkin_code: str,
    method: CheckinMethod = "code",
    operator: str = "会务签到台",
) -> CheckinResult:
    normalized = normalize_checkin_code(checkin_code)
    op = operator.strip() or "会务签到台"

    with get_connection(db_path) as conn:
        _ensure_conference_exists(conn, code)
        reg = conn.execute(
            "SELECT * FROM registrations WHERE conference_code = ? AND checkin_code = ?",
            (code, normalized),
        ).fetchone()
        if not reg:
            raise NotFoundError(f"未找到签到码 {normalized} 对应的报名记录。")
        if reg["status"] == "cancelled":
            raise ConflictError(f"签到码 {normalized} 对应的报名已取消，无法核销。")

        existing_checkin = conn.execute(
            "SELECT * FROM checkins WHERE registration_id = ?", (reg["id"],)
        ).fetchone()
        if existing_checkin:
            stats = _compute_stats(conn, code)
            refreshed = conn.execute(
                """
                SELECT r.*, c.checked_in_at
                FROM registrations r
                LEFT JOIN checkins c ON c.registration_id = r.id
                WHERE r.id = ?
                """,
                (reg["id"],),
            ).fetchone()
            return CheckinResult(
                already_checked_in=True,
                message=f"{reg['name']} 已于 {existing_checkin['checked_in_at']} 完成签到，本次未重复计数。",
                registration=_row_to_registration(refreshed),
                method=existing_checkin["method"],
                operator=existing_checkin["operator"],
                checked_in_at=existing_checkin["checked_in_at"],
                checked_in_count=stats.checked_in_count,
                registration_count=stats.registration_count,
            )

        now = _now_iso()
        conn.execute(
            """
            INSERT INTO checkins (registration_id, conference_code, method, operator, checked_in_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (reg["id"], code, method, op, now),
        )
        conn.execute(
            "UPDATE registrations SET status = 'checked_in' WHERE id = ?", (reg["id"],)
        )
        stats = _compute_stats(conn, code)
        refreshed = conn.execute(
            """
            SELECT r.*, c.checked_in_at
            FROM registrations r
            LEFT JOIN checkins c ON c.registration_id = r.id
            WHERE r.id = ?
            """,
            (reg["id"],),
        ).fetchone()
        return CheckinResult(
            already_checked_in=False,
            message=f"{reg['name']} 签到成功！欢迎参加本场学术会议。",
            registration=_row_to_registration(refreshed),
            method=method,
            operator=op,
            checked_in_at=now,
            checked_in_count=stats.checked_in_count,
            registration_count=stats.registration_count,
        )


def list_materials(db_path: str | Path, code: str) -> list[MaterialItem]:
    with get_connection(db_path) as conn:
        _ensure_conference_exists(conn, code)
        rows = conn.execute(
            "SELECT * FROM materials WHERE conference_code = ? ORDER BY id DESC", (code,)
        ).fetchall()
        return [MaterialItem(**dict(r)) for r in rows]


def _match_score(text: str, keywords: list[str]) -> int:
    lowered = text.lower()
    return sum(1 for kw in keywords if kw and kw in lowered)


def _extract_keywords(question: str) -> list[str]:
    base_terms = [
        "签到",
        "议程",
        "日程",
        "时间",
        "地点",
        "报告厅",
        "分会场",
        "分论坛",
        "资料",
        "讲义",
        "手册",
        "白皮书",
        "海报",
        "主旨",
        "报名",
        "讲者",
        "开幕",
        "闭幕",
        "公告",
        "交通",
    ]
    lowered = question.lower()
    found = [t for t in base_terms if t in lowered]
    for token in lowered.replace("？", " ").replace("?", " ").replace("，", " ").split():
        if len(token) >= 2 and token not in found:
            found.append(token)
    return found


def answer_conference_question(
    db_path: str | Path, code: str, question: str
) -> AiAskResponse:
    """基于实时会议数据的离线有据问答，并记录问答日志。"""
    overview = get_conference_overview(db_path, code)
    q = question.strip()
    keywords = _extract_keywords(q)
    sources: list[str] = []
    parts: list[str] = []

    conf = overview.conference
    if any(k in q for k in ("地点", "在哪", "哪里", "时间", "什么时候", "主办", "会场")):
        parts.append(
            f"会议「{conf.title}」于 {conf.start_date} 至 {conf.end_date} 在 {conf.venue} 举办，主办方为 {conf.organizer}。"
        )
        sources.append(f"会议信息：{conf.code}")

    if any(k in q for k in ("签到", "核销", "报名", "参会码", "二维码")):
        parts.append(
            f"当前共有 {conf.stats.registration_count} 人报名、{conf.stats.checked_in_count} 人已完成签到（签到率 {conf.stats.checkin_rate}%）。"
            "签到支持扫码或输入电子签到码（格式如 CF-100001），重复核销不会重复计数。"
        )
        sources.append("实时统计：报名与签到台账")
        for ann in overview.announcements:
            if ann.level == "important" or "签到" in ann.title or "签到" in ann.body:
                parts.append(f"【{ann.title}】{ann.body}")
                sources.append(f"会议公告：{ann.title}")

    if any(k in q for k in ("议程", "日程", "安排", "报告", "分论坛", "主旨", "演讲", "讲者", "开幕", "闭幕", "海报")):
        scored_sessions = sorted(
            overview.sessions,
            key=lambda s: _match_score(f"{s.title} {s.speaker} {s.track} {s.room} {s.abstract}", keywords),
            reverse=True,
        )
        lines = [
            f"- {s.start_time[11:]}–{s.end_time[11:]}｜{s.title}（{s.speaker}，{s.room}）"
            for s in scored_sessions[:4]
        ]
        parts.append("为您查到以下会议议程安排：\n" + "\n".join(lines))
        sources.extend([f"议程：{s.title}" for s in scored_sessions[:2]])

    if any(k in q for k in ("资料", "讲义", "手册", "下载", "ppt", "PDF", "pdf", "白皮书", "论文", "文件")):
        mat_lines = [
            f"- {m.title}（{m.file_size}，已查阅 {m.download_count} 次）：{m.summary}"
            for m in overview.materials
        ]
        parts.append("当前已发布的会议资料如下：\n" + "\n".join(mat_lines))
        sources.extend([f"资料：{m.title}" for m in overview.materials])

    if any(k in q for k in ("公告", "通知", "提醒", "变更")) and "会议公告：" not in " ".join(sources):
        ann_lines = [f"- 【{a.title}】{a.body}" for a in overview.announcements]
        parts.append("最新会议公告：\n" + "\n".join(ann_lines))
        sources.extend([f"会议公告：{a.title}" for a in overview.announcements])

    if not parts:
        # 通用摘要兜底
        parts.append(
            f"这是「{conf.title}」的离线有据会务助手。目前会议共有 {conf.stats.session_count} 场议程、"
            f"{conf.stats.material_count} 份公开资料和 {conf.stats.announcement_count} 条公告。"
            "你可以直接问我：大会有哪些议程？在哪里签到？有哪些资料可以下载？"
        )
        sources.append(f"会议概览：{conf.code}")

    answer = "\n\n".join(parts)
    unique_sources = list(dict.fromkeys(sources))

    with get_connection(db_path) as conn:
        conn.execute(
            """
            INSERT INTO ai_messages (conference_code, role, question, answer, sources_json, mode, created_at)
            VALUES (?, 'user', ?, ?, ?, 'offline_grounded', ?)
            """,
            (
                code,
                q,
                answer,
                json.dumps(unique_sources, ensure_ascii=False),
                _now_iso(),
            ),
        )

    return AiAskResponse(answer=answer, sources=unique_sources, mode="offline_grounded")


def inspect_row_dict(row: sqlite3.Row) -> dict[str, Any]:
    return dict(row)
