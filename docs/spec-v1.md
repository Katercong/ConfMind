# ConfMind 智会通 · v1.0 数据模型与 REST 接口契约

> JSON 字段统一使用 `snake_case`。所有演示数据均须标记 `is_demo` 或在说明中注明为模拟数据。

## 1. 数据表结构（SQLite WAL + 外键约束）

| 表名 | 核心字段 | 关键约束 / 语义 |
| :--- | :--- | :--- |
| `conferences` | `id`, `code`, `title`, `subtitle`, `venue`, `start_date`, `end_date`, `organizer`, `status`, `is_demo`, `created_at` | `code` 唯一（演示：`PTU-2026`） |
| `sessions` | `id`, `conference_code`, `title`, `speaker`, `affiliation`, `track`, `room`, `start_time`, `end_time`, `abstract`, `sort_order` | 外键关联 `conferences.code` |
| `registrations` | `id`, `conference_code`, `name`, `organization`, `role`, `contact`, `checkin_code`, `status`, `created_at` | `UNIQUE(conference_code, contact)` 防重复报名；`UNIQUE(checkin_code)`（格式 `CF-XXXXXX`）；`status`: `registered` / `checked_in` / `cancelled` |
| `checkins` | `id`, `registration_id`, `conference_code`, `method`, `operator`, `checked_in_at` | `UNIQUE(registration_id)` 保证核销签到严格幂等；`method`: `qr` / `code` / `manual` |
| `materials` | `id`, `conference_code`, `session_id`, `title`, `category`, `file_url`, `file_size`, `summary`, `download_count`, `published_at` | `category`: `slides` / `handbook` / `poster` / `paper` |
| `announcements` | `id`, `conference_code`, `title`, `body`, `level`, `published_at` | `level`: `info` / `important` |
| `ai_messages` | `id`, `conference_code`, `role`, `question`, `answer`, `sources_json`, `mode`, `created_at` | 记录参会者与会务助手的问答留痕 |

## 2. REST API 契约

### 已在 v0.1 脚手架实现

| 方法与路径 | 说明 | 请求体 / 返回码 |
| :--- | :--- | :--- |
| `GET /api/v1/health` | 服务健康检查 | `200` `{"status":"ok","service":"confmind","version":"0.1.0"}` |
| `GET /api/v1/conferences` | 会议列表 | `200` `ConferenceSummary[]` |
| `GET /api/v1/conferences/{code}/overview` | 会议全景（基础信息、统计、议程、报名、资料、公告） | `200` `ConferenceOverview`；未知 `code` 返回 `404` |
| `POST /api/v1/conferences/{code}/registrations` | 在线报名注册，生成唯一 `CF-XXXXXX` 签到码 | `201` `RegistrationItem`；同一会议相同 `contact` 重复报名返回 `409` |
| `POST /api/v1/conferences/{code}/checkins` | 现场核销签到（严格幂等） | 请求 `{"checkin_code":"CF-...","method":"code","operator":"会务台"}`；首次 `200` (`already_checked_in: false`)，重复 `200` (`already_checked_in: true`)，不存在 `404` |
| `GET /api/v1/conferences/{code}/materials` | 获取会议资料列表 | `200` `MaterialItem[]` |
| `POST /api/v1/conferences/{code}/ai/ask` | 基于当前会议数据的 AI 会务问答（默认离线有据模式） | 请求 `{"question":"..."}`；返回 `answer`, `sources[]`, `mode` |

### 规划在 Phase 1 补齐（完整 CRUD 与主办方管理）

| 方法与路径 | 说明 |
| :--- | :--- |
| `POST /api/v1/conferences` | 创建新学术会议（主办方） |
| `POST /api/v1/conferences/{code}/sessions` / `PUT` / `DELETE` | 议程增删改与排序 |
| `GET /api/v1/conferences/{code}/registrations` | 报名名单检索与筛选（支持状态/关键词） |
| `GET /api/v1/conferences/{code}/registrations/export.csv` | 导出参会与签到核对 CSV 花名册 |
| `POST /api/v1/conferences/{code}/materials` / `POST .../download` | 发布会议资料与下载次数统计 |
| `POST /api/v1/conferences/{code}/announcements` | 发布会议即时公告 |
| `GET /api/v1/conferences/{code}/registrations/{checkin_code}/qrcode` | 生成签到二维码 PNG |
| `PATCH /api/v1/conferences/{code}/registrations/{id}/status` | 取消/恢复报名状态（含审计说明） |
