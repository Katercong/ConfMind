"""REST API Pydantic 数据契约模型（与 docs/spec-v1.md 对齐）。"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

RegistrationStatus = Literal["registered", "checked_in", "cancelled"]
CheckinMethod = Literal["qr", "code", "manual"]
MaterialCategory = Literal["slides", "handbook", "poster", "paper"]
AnnouncementLevel = Literal["info", "important"]


class HealthResponse(BaseModel):
    status: Literal["ok"] = "ok"
    service: str = "confmind"
    version: str


class ConferenceStats(BaseModel):
    registration_count: int
    checked_in_count: int
    session_count: int
    material_count: int
    announcement_count: int
    checkin_rate: float


class ConferenceSummary(BaseModel):
    id: int
    code: str
    title: str
    subtitle: str
    venue: str
    start_date: str
    end_date: str
    organizer: str
    status: str
    is_demo: bool
    stats: ConferenceStats


class SessionItem(BaseModel):
    id: int
    conference_code: str
    title: str
    speaker: str
    affiliation: str
    track: str
    room: str
    start_time: str
    end_time: str
    abstract: str
    sort_order: int


class RegistrationCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=60, description="参会者姓名")
    organization: str = Field(default="", max_length=120, description="所在院系或单位")
    role: str = Field(default="参会代表", max_length=40, description="参会身份")
    contact: str = Field(..., min_length=3, max_length=120, description="联系方式（演示可用虚构邮箱/尾号）")


class RegistrationItem(BaseModel):
    id: int
    conference_code: str
    name: str
    organization: str
    role: str
    contact: str
    checkin_code: str
    status: RegistrationStatus
    created_at: str
    checked_in_at: str | None = None


class CheckinRequest(BaseModel):
    checkin_code: str = Field(..., min_length=4, max_length=32, description="电子签到码，例如 CF-100001")
    method: CheckinMethod = "code"
    operator: str = Field(default="会务签到台", max_length=60)


class CheckinResult(BaseModel):
    already_checked_in: bool
    message: str
    registration: RegistrationItem
    method: CheckinMethod
    operator: str
    checked_in_at: str
    checked_in_count: int
    registration_count: int


class MaterialItem(BaseModel):
    id: int
    conference_code: str
    session_id: int | None
    title: str
    category: MaterialCategory
    file_url: str
    file_size: str
    summary: str
    download_count: int
    published_at: str


class AnnouncementItem(BaseModel):
    id: int
    conference_code: str
    title: str
    body: str
    level: AnnouncementLevel
    published_at: str


class ConferenceOverview(BaseModel):
    conference: ConferenceSummary
    sessions: list[SessionItem]
    registrations: list[RegistrationItem]
    materials: list[MaterialItem]
    announcements: list[AnnouncementItem]


class AiAskRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=400, description="向会务助手提出的问题")


class AiAskResponse(BaseModel):
    answer: str
    sources: list[str]
    mode: Literal["offline_grounded"] = "offline_grounded"
