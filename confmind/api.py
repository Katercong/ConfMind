"""ConfMind 智会通 FastAPI 应用入口。"""

from __future__ import annotations

import os
import secrets
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from confmind import __version__, db
from confmind import schemas as m
from confmind.qr import render_qr_png

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = ROOT_DIR / "data" / "confmind.db"
FRONTEND_DIST_DIR = ROOT_DIR / "frontend" / "dist"


def create_app(db_path: str | Path | None = None, organizer_token: str | None = None) -> FastAPI:
    resolved_db = Path(db_path or os.getenv("CONFMIND_DB_PATH") or DEFAULT_DB_PATH)
    db.init_db(resolved_db)
    db.seed_demo_conference(resolved_db)

    application = FastAPI(
        title="ConfMind 智会通 · PTU 学术会议会务服务 API",
        version=__version__,
        description="面向高校学术会议的报名注册、议程发布、幂等签到、资料分发与离线有据 AI 会务问答服务。",
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://127.0.0.1:5173",
            "http://localhost:5173",
            "http://127.0.0.1:5174",
            "http://localhost:5174",
            "http://127.0.0.1:4173",
            "http://localhost:4173",
        ],
        allow_origin_regex=r"^https?://(127\.0\.0\.1|localhost)(:\d+)?$|^https://.*\.trycloudflare\.com$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Content-Disposition"],
    )

    token = (
        (organizer_token or "").strip()
        or os.getenv("CONFMIND_ORGANIZER_TOKEN", "").strip()
        or "ptu-demo-2026"
    ).encode()

    def require_organizer(request: Request):
        for name, value in request.headers.raw:
            if name == b"authorization":
                parts = value.split(None, 1)
                if len(parts) != 2 or parts[0].lower() != b"bearer":
                    continue
                value = parts[1]
            elif name != b"x-organizer-token":
                continue
            if secrets.compare_digest(value.strip(), token):
                return
        raise HTTPException(401, "主办方口令缺失或错误", headers={"WWW-Authenticate": "Bearer"})

    @application.exception_handler(db.NotFoundError)
    @application.exception_handler(db.ConflictError)
    async def business_error(request: Request, exc: Exception):
        return JSONResponse(
            {"detail": str(exc)}, status_code=404 if isinstance(exc, db.NotFoundError) else 409
        )

    protected = [Depends(require_organizer)]
    conferences = "/api/v1/conferences"
    meeting = conferences + "/{code}"
    registrations = meeting + "/registrations"

    @application.post("/api/v1/organizer/verify", dependencies=protected)
    def verify() -> m.OrganizerVerifyResponse:
        return m.OrganizerVerifyResponse()

    @application.get("/api/v1/health", tags=["system"])
    def health() -> m.HealthResponse:
        return m.HealthResponse(version=__version__)

    @application.get(conferences, tags=["conferences"])
    def get_conferences() -> list[m.ConferenceSummary]:
        return db.list_conferences(resolved_db)

    @application.post(conferences, status_code=201, dependencies=protected)
    def create_conference(payload: m.ConferenceCreate) -> m.ConferenceSummary:
        return db.create_conference(resolved_db, payload)

    @application.get(meeting + "/overview", tags=["conferences"])
    def get_overview(code: str) -> m.ConferenceOverview:
        return db.get_conference_overview(resolved_db, code)

    @application.get(meeting + "/sessions")
    def sessions(code: str, track: str | None = None, q: str | None = None) -> list[m.SessionItem]:
        return db.list_sessions(resolved_db, code, track, q)

    @application.post(meeting + "/sessions", status_code=201, dependencies=protected)
    def create_session(code: str, payload: m.SessionCreate) -> m.SessionItem:
        return db.create_session(resolved_db, code, payload)

    @application.put(meeting + "/sessions/{session_id}", dependencies=protected)
    def update_session(code: str, session_id: m.SqliteId, payload: m.SessionUpdate) -> m.SessionItem:
        return db.update_session(resolved_db, code, session_id, payload)

    @application.delete(meeting + "/sessions/{session_id}", dependencies=protected)
    def delete_session(code: str, session_id: m.SqliteId) -> m.DeleteResponse:
        return db.delete_session(resolved_db, code, session_id)

    @application.post(registrations, status_code=201, tags=["registrations"])
    def register_attendee(code: str, payload: m.RegistrationCreate) -> m.RegistrationItem:
        return db.create_registration(resolved_db, code, payload)

    @application.get(registrations, dependencies=protected)
    def list_registrations(
        code: str, status: m.RegistrationStatus | None = None, q: str | None = None
    ) -> list[m.RegistrationItem]:
        return db.list_registrations(resolved_db, code, status, q)

    @application.get(registrations + "/export.csv", dependencies=protected, response_class=Response)
    def export_csv(code: str, status: m.RegistrationStatus | None = None, q: str | None = None):
        csv_text = db.export_registrations_csv(resolved_db, code, status, q)
        return Response(
            content=csv_text.encode("utf-8"),
            media_type="text/csv; charset=utf-8",
            headers={
                "Content-Disposition": f'attachment; filename="confmind-{code}-registrations.csv"'
            },
        )

    @application.patch(registrations + "/{registration_id}/status", dependencies=protected)
    def update_status(
        code: str, registration_id: m.SqliteId, payload: m.RegistrationStatusUpdate
    ) -> m.RegistrationStatusResult:
        return db.update_registration_status(resolved_db, code, registration_id, payload)

    @application.get(registrations + "/{checkin_code}/qrcode", response_class=Response)
    def qr(code: str, checkin_code: str):
        normalized = db.get_registration_by_checkin_code(
            resolved_db, code, checkin_code
        ).checkin_code
        return Response(
            render_qr_png(f"CONFMIND:{code}:{normalized}"),
            media_type="image/png",
            headers={"Cache-Control": "no-store", "X-Checkin-Code": normalized},
        )

    @application.post(meeting + "/checkins", tags=["checkins"])
    def checkin_attendee(code: str, payload: m.CheckinRequest) -> m.CheckinResult:
        return db.perform_checkin(resolved_db, code, **payload.model_dump())

    @application.get(meeting + "/materials", tags=["materials"])
    def get_materials(code: str) -> list[m.MaterialItem]:
        return db.list_materials(resolved_db, code)

    @application.post(meeting + "/materials", status_code=201, dependencies=protected)
    def create_material(code: str, payload: m.MaterialCreate) -> m.MaterialItem:
        return db.create_material(resolved_db, code, payload)

    @application.post(meeting + "/materials/{material_id}/download")
    def download(code: str, material_id: m.SqliteId) -> m.MaterialItem:
        return db.increment_material_download(resolved_db, code, material_id)

    @application.get(meeting + "/announcements")
    def announcements(code: str) -> list[m.AnnouncementItem]:
        return db.list_announcements(resolved_db, code)

    @application.post(meeting + "/announcements", status_code=201, dependencies=protected)
    def create_announcement(code: str, payload: m.AnnouncementCreate) -> m.AnnouncementItem:
        return db.create_announcement(resolved_db, code, payload)

    @application.post(meeting + "/ai/ask", tags=["ai"])
    def ask_ai(code: str, payload: m.AiAskRequest) -> m.AiAskResponse:
        return db.answer_conference_question(resolved_db, code, payload.question)

    if FRONTEND_DIST_DIR.is_dir():
        application.mount(
            "/", StaticFiles(directory=str(FRONTEND_DIST_DIR), html=True), name="frontend"
        )

    return application


app = create_app()
