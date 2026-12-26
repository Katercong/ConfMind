"""REST API Pydantic 数据契约模型（与 docs/spec-v1.md 对齐）。"""

from __future__ import annotations

import re
from datetime import date, datetime
from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

SqliteId = Annotated[int, Field(ge=-(2**63), le=2**63 - 1)]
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
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(..., min_length=1, max_length=60, description="参会者姓名")
    organization: str = Field(default="", max_length=120, description="所在院系或单位")
    role: str = Field(default="参会代表", max_length=40, description="参会身份")
    contact: str = Field(
        ..., min_length=3, max_length=120, description="联系方式（演示可用虚构邮箱/尾号）"
    )


class PublicRegistrationOut(BaseModel):
    id: int
    conference_code: str
    name: str
    organization: str
    role: str
    checkin_code: str
    status: RegistrationStatus
    created_at: str
    checked_in_at: str | None = None


class RegistrationItem(PublicRegistrationOut):
    contact: str


class CheckinRequest(BaseModel):
    checkin_code: str = Field(
        ..., min_length=4, max_length=80, description="电子签到码，例如 CF-100001"
    )
    method: CheckinMethod = "code"
    operator: str = Field(default="会务签到台", max_length=60)


class CheckinResult(BaseModel):
    already_checked_in: bool
    message: str
    registration: PublicRegistrationOut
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
    registrations: list[PublicRegistrationOut]
    materials: list[MaterialItem]
    announcements: list[AnnouncementItem]


class AiAskRequest(BaseModel):
    question: str = Field(..., min_length=1, max_length=400, description="向会务助手提出的问题")


class AiSourceCard(BaseModel):
    kind: Literal["conference", "session", "registration_stats", "material", "announcement"]
    title: str
    detail: str
    ref_id: int | None = None


class AiAskResponse(BaseModel):
    answer: str
    sources: list[str]
    mode: Literal["offline_grounded", "llm_augmented"] = "offline_grounded"
    source_cards: list[AiSourceCard] = Field(default_factory=list)
    fallback_reason: str | None = None


class OrganizerVerifyResponse(BaseModel):
    authorized: Literal[True] = True
    role: Literal["organizer"] = "organizer"


ConferenceStatus = Literal["upcoming", "ongoing", "ended"]


class _Input(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)


class ConferenceCreate(_Input):
    code: str = Field(pattern=r"^[A-Z0-9][A-Z0-9_-]{2,31}$")
    title: str = Field(min_length=2, max_length=120)
    subtitle: str = Field("", max_length=200)
    venue: str = Field(min_length=2, max_length=120)
    organizer: str = Field(min_length=2, max_length=120)
    start_date: str = Field(pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
    end_date: str = Field(pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
    status: ConferenceStatus = "upcoming"
    is_demo: bool = True

    @field_validator("code", mode="before")
    @classmethod
    def normalize(cls, value):
        return value.strip().upper() if isinstance(value, str) else value

    @model_validator(mode="after")
    def dates(self) -> Self:
        if date.fromisoformat(self.end_date) < date.fromisoformat(self.start_date):
            raise ValueError("结束日期不能早于开始日期")
        return self


class SessionCreate(_Input):
    title: str = Field(min_length=1, max_length=160)
    speaker: str = Field(min_length=1, max_length=80)
    affiliation: str = Field("", max_length=120)
    track: str = Field("主会场", min_length=1, max_length=60)
    room: str = Field(min_length=1, max_length=80)
    start_time: str = Field(min_length=1, max_length=40)
    end_time: str = Field(min_length=1, max_length=40)
    abstract: str = Field("", max_length=1000)
    sort_order: int = Field(0, ge=0, le=9999, strict=True)

    @model_validator(mode="after")
    def times(self) -> Self:
        def parse(value: str) -> datetime | None:
            if not re.match(r"^\d{4}-\d{1,2}-\d{1,2}", value):
                return None
            if not re.fullmatch(
                r"\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?"
                r"(?:Z|[+-]\d{2}:?[0-5]\d)?)?",
                value,
            ):
                raise ValueError("请填写有效的日期和时间")
            return datetime.fromisoformat(value)

        start, end = parse(self.start_time), parse(self.end_time)
        if start is None or end is None:
            return self
        if (start.tzinfo is None) != (end.tzinfo is None) or end <= start:
            raise ValueError("时间须使用一致的时区格式，结束时间须晚于开始时间")
        return self


class SessionUpdate(SessionCreate):
    pass


class DeleteResponse(BaseModel):
    deleted: Literal[True] = True
    id: int


class RegistrationStatusUpdate(_Input):
    status: Literal["registered", "cancelled"]
    reason: str = Field("", max_length=200)
    operator: str = Field("会务管理员", min_length=1, max_length=60)


class RegistrationStatusResult(RegistrationStatusUpdate):
    registration: RegistrationItem
    previous_status: RegistrationStatus
    changed: bool
    updated_at: str


class MaterialCreate(_Input):
    title: str = Field(min_length=1, max_length=160)
    category: MaterialCategory
    file_url: str = Field(min_length=1, max_length=500)
    file_size: str = Field("", max_length=40)
    summary: str = Field("", max_length=500)
    session_id: SqliteId | None = None

    @field_validator("file_url", mode="before")
    @classmethod
    def safe_url(cls, value: str) -> str:
        if (
            not isinstance(value, str)
            or re.search(r"[\s\\\x00-\x1f\x7f-\x9f\ufeff]", value)
            or not re.match(
                r"/(?!/)|https?://[^/?#:@]+(?::[0-9]+)?(?:[/?#]|$)", value, re.IGNORECASE | re.ASCII
            )
        ):
            raise ValueError("请使用站内路径或 HTTP(S) 链接")
        return value


class AnnouncementCreate(_Input):
    title: str = Field(min_length=1, max_length=120)
    body: str = Field(min_length=1, max_length=2000)
    level: AnnouncementLevel = "info"
