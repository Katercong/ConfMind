"""ConfMind 智会通 FastAPI 应用入口。"""

from __future__ import annotations

import os
from pathlib import Path

from fastapi import FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from confmind import __version__
from confmind.db import (
    ConflictError,
    NotFoundError,
    answer_conference_question,
    create_registration,
    get_conference_overview,
    init_db,
    list_conferences,
    list_materials,
    perform_checkin,
    seed_demo_conference,
)
from confmind.schemas import (
    AiAskRequest,
    AiAskResponse,
    CheckinRequest,
    CheckinResult,
    ConferenceOverview,
    ConferenceSummary,
    HealthResponse,
    MaterialItem,
    RegistrationCreate,
    RegistrationItem,
)

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = ROOT_DIR / "data" / "confmind.db"
FRONTEND_DIST_DIR = ROOT_DIR / "frontend" / "dist"


def create_app(db_path: str | Path | None = None) -> FastAPI:
    resolved_db = Path(db_path or os.getenv("CONFMIND_DB_PATH") or DEFAULT_DB_PATH)
    init_db(resolved_db)
    seed_demo_conference(resolved_db)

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
    )

    @application.get("/api/v1/health", response_model=HealthResponse, tags=["system"])
    def health() -> HealthResponse:
        return HealthResponse(version=__version__)

    @application.get("/api/v1/conferences", response_model=list[ConferenceSummary], tags=["conferences"])
    def get_conferences() -> list[ConferenceSummary]:
        return list_conferences(resolved_db)

    @application.get(
        "/api/v1/conferences/{code}/overview",
        response_model=ConferenceOverview,
        tags=["conferences"],
    )
    def get_overview(code: str) -> ConferenceOverview:
        try:
            return get_conference_overview(resolved_db, code)
        except NotFoundError as exc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    @application.post(
        "/api/v1/conferences/{code}/registrations",
        response_model=RegistrationItem,
        status_code=status.HTTP_201_CREATED,
        tags=["registrations"],
    )
    def register_attendee(code: str, payload: RegistrationCreate) -> RegistrationItem:
        try:
            return create_registration(resolved_db, code, payload)
        except NotFoundError as exc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
        except ConflictError as exc:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc

    @application.post(
        "/api/v1/conferences/{code}/checkins",
        response_model=CheckinResult,
        tags=["checkins"],
    )
    def checkin_attendee(code: str, payload: CheckinRequest) -> CheckinResult:
        try:
            return perform_checkin(
                resolved_db,
                code,
                payload.checkin_code,
                method=payload.method,
                operator=payload.operator,
            )
        except NotFoundError as exc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
        except ConflictError as exc:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc

    @application.get(
        "/api/v1/conferences/{code}/materials",
        response_model=list[MaterialItem],
        tags=["materials"],
    )
    def get_materials(code: str) -> list[MaterialItem]:
        try:
            return list_materials(resolved_db, code)
        except NotFoundError as exc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    @application.post(
        "/api/v1/conferences/{code}/ai/ask",
        response_model=AiAskResponse,
        tags=["ai"],
    )
    def ask_ai(code: str, payload: AiAskRequest) -> AiAskResponse:
        try:
            return answer_conference_question(resolved_db, code, payload.question)
        except NotFoundError as exc:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc

    if FRONTEND_DIST_DIR.is_dir():
        application.mount(
            "/", StaticFiles(directory=str(FRONTEND_DIST_DIR), html=True), name="frontend"
        )

    return application


app = create_app()
