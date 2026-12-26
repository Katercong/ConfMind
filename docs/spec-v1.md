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
| `ai_messages` | `id`, `conference_code`, `role`, `question`, `answer`, `sources_json`, `mode`, `created_at` | 记录参会者与会务助手的问答留痕（`mode`: `offline_grounded` / `llm_augmented`） |
| `registration_audits` | `id`, `registration_id`, `conference_code`, `from_status`, `to_status`, `reason`, `operator`, `created_at` | 报名状态变更审计流水；外键关联 `registrations(id)` 与 `conferences(code)`（`ON DELETE CASCADE`） |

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

### 主办方轻量口令鉴权（Phase 1）

- **请求头**：支持 `X-Organizer-Token: <token>` 或 `Authorization: Bearer <token>`。
- **口令解析优先级**（`create_app(db_path=None, organizer_token=None)`）：
  1. 显式传入的非空白 `organizer_token` 参数；
  2. 非空白环境变量 `CONFMIND_ORGANIZER_TOKEN`；
  3. 演示默认口令 `"ptu-demo-2026"`。
- **校验方式**：使用 `secrets.compare_digest` 进行常量时间比较；缺失或错误时返回 `401 Unauthorized`，并附带响应头 `WWW-Authenticate: Bearer` 与中文 `detail`。
- **需主办方口令的接口**：
  - `POST /api/v1/organizer/verify`
  - `POST /api/v1/conferences`
  - `POST /api/v1/conferences/{code}/sessions`
  - `PUT /api/v1/conferences/{code}/sessions/{session_id}`
  - `DELETE /api/v1/conferences/{code}/sessions/{session_id}`
  - `GET /api/v1/conferences/{code}/registrations`
  - `GET /api/v1/conferences/{code}/registrations/export.csv`
  - `PATCH /api/v1/conferences/{code}/registrations/{registration_id}/status`
  - `POST /api/v1/conferences/{code}/materials`
  - `POST /api/v1/conferences/{code}/announcements`
- **公开 / 参会端接口（免口令，兼容 v0.1 Web/小程序）**：
  - `GET /api/v1/health`
  - `GET /api/v1/conferences`
  - `GET /api/v1/conferences/{code}/overview`
  - `GET /api/v1/conferences/{code}/sessions`
  - `GET /api/v1/conferences/{code}/materials`
  - `POST /api/v1/conferences/{code}/materials/{material_id}/download`
  - `GET /api/v1/conferences/{code}/announcements`
  - `POST /api/v1/conferences/{code}/registrations`
  - `GET /api/v1/conferences/{code}/registrations/{checkin_code}/qrcode`
  - `POST /api/v1/conferences/{code}/checkins`
  - `POST /api/v1/conferences/{code}/ai/ask`

### Phase 1 完整契约（主办方管理、二维码、CSV 导出与增强问答）

| 方法与路径 | 鉴权 | 契约说明 |
| :--- | :--- | :--- |
| `POST /api/v1/organizer/verify` | 主办方 | 返回 `200` `{"authorized": true, "role": "organizer"}`（`OrganizerVerifyResponse`） |
| `POST /api/v1/conferences` | 主办方 | `ConferenceCreate`：`code`（去空格转大写，正则 `^[A-Z0-9][A-Z0-9_-]{2,31}$`）、`title`（去空格 2..120）、`subtitle`（默认 `""`，0..200）、`venue`（2..120）、`start_date`/`end_date`（有效 `YYYY-MM-DD`，且 `end_date >= start_date`）、`organizer`（2..120）、`status`（`upcoming`/`ongoing`/`ended`，默认 `upcoming`）、`is_demo`（默认 `true`）；成功返回 `201` `ConferenceSummary`，重复 `code` 返回 `409` |
| `GET /api/v1/conferences/{code}/sessions` | 公开 | 支持 `track` 与 `q`（大小写不敏感匹配 title/speaker/affiliation/room/abstract）；按 `sort_order ASC, start_time ASC, id ASC` 返回 `200` `SessionItem[]`；未知会议返回 `404` |
| `POST /api/v1/conferences/{code}/sessions` | 主办方 | `SessionCreate`：`title`(1..160)、`speaker`(1..80)、`affiliation`(`""`, 0..120)、`track`(`"主会场"`, 1..60)、`room`(1..80)、`start_time`(1..40)、`end_time`(1..40；若均可解析为 `YYYY-MM-DD HH:MM` 或 ISO datetime 则须 `end_time > start_time`)、`abstract`(`""`, 0..1000)、`sort_order`(0..9999，默认 `0`)；返回 `201` `SessionItem`；未知会议返回 `404` |
| `PUT /api/v1/conferences/{code}/sessions/{session_id}` | 主办方 | `SessionUpdate`（同 `SessionCreate`），严格限定 `WHERE id = ? AND conference_code = ?`；返回 `200` `SessionItem`；未知会议或非本会议议程返回 `404` |
| `DELETE /api/v1/conferences/{code}/sessions/{session_id}` | 主办方 | 严格限定 `WHERE id = ? AND conference_code = ?`；关联资料外键 `ON DELETE SET NULL` 置空保留；返回 `200` `{"deleted": true, "id": session_id}`（`DeleteResponse`）；不存在返回 `404` |
| `GET /api/v1/conferences/{code}/registrations` | 主办方 | 支持 `status`（`registered`/`checked_in`/`cancelled`）与 `q`（大小写不敏感匹配 name/organization/role/contact/checkin_code，转义 LIKE 通配符 `%`/`_`/`\`）；按 `r.id DESC` 返回 `200` `RegistrationItem[]`；未知会议返回 `404` |
| `GET /api/v1/conferences/{code}/registrations/export.csv` | 主办方 | 支持与 `GET .../registrations` 相同的 `status`/`q` 筛选；返回 `200` `text/csv; charset=utf-8`，响应头 `Content-Disposition: attachment; filename="confmind-{code}-registrations.csv"`；正文以 UTF-8 BOM `\ufeff` 开头，列头：`签到码,姓名,单位/院系,身份,联系方式,报名状态,报名时间,签到时间,签到方式,核销人`；对以 `=`/`+`/`-`/`@`/`\t`/`\r`（或前导空白后跟 `=`/`+`/`-`/`@`）开头的单元格前置单引号 `'` 防公式注入；未知会议返回 `404` |
| `PATCH /api/v1/conferences/{code}/registrations/{registration_id}/status` | 主办方 | `RegistrationStatusUpdate`：`status`（`registered`/`cancelled`）、`reason`(`""`, 0..200)、`operator`(`"会务管理员"`, 1..60)；状态机：`registered ↔ cancelled` 更新并写入 `registration_audits`（`changed=true`），同状态重复提交幂等返回 `200`（`changed=false`），`checked_in -> cancelled/registered` 返回 `409 Conflict`；严格限定 `conference_code`；返回 `RegistrationStatusResult`（`registration`, `previous_status`, `status`, `changed`, `reason`, `operator`, `updated_at`） |
| `GET /api/v1/conferences/{code}/registrations/{checkin_code}/qrcode` | 公开 | 规范化 `checkin_code`；编码载荷 `CONFMIND:{code}:{normalized_checkin_code}`；返回 `200` `image/png`（纯 Python `qrcode.get_matrix()` + `struct`/`zlib`，不依赖 Pillow/PyPNG），响应头 `Cache-Control: no-store`、`X-Checkin-Code: {normalized_checkin_code}`；未知会议或签到码返回 `404`，已取消报名返回 `409` |
| `POST /api/v1/conferences/{code}/checkins` | 公开 | 兼容直接传入 `CF-XXXXXX` 或二维码载荷 `CONFMIND:{code}:{checkin_code}`（`checkin_code` `max_length=80`）；若带 `CONFMIND:` 前缀且会议码不匹配或格式非法则返回 `404`；`BEGIN IMMEDIATE` 事务 + `IntegrityError` 兜底保证高并发严格幂等 |
| `POST /api/v1/conferences/{code}/materials` | 主办方 | `MaterialCreate`：`title`(1..160)、`category`（`slides`/`handbook`/`poster`/`paper`）、`file_url`(1..500，仅允许 `/`, `http://`, `https://` 开头)、`file_size`(`""`, 0..40)、`summary`(`""`, 0..500)、`session_id`(`int | None`)；若传 `session_id` 则须属于当前会议，否则 `404`；返回 `201` `MaterialItem` |
| `POST /api/v1/conferences/{code}/materials/{material_id}/download` | 公开 | SQL 原子自增 `download_count = download_count + 1`（限定 `WHERE id = ? AND conference_code = ?`）；返回 `200` `MaterialItem`；不存在返回 `404` |
| `GET /api/v1/conferences/{code}/announcements` | 公开 | 按 `id DESC` 返回 `200` `AnnouncementItem[]`；未知会议返回 `404` |
| `POST /api/v1/conferences/{code}/announcements` | 主办方 | `AnnouncementCreate`：`title`(1..120)、`body`(1..2000)、`level`（`info`/`important`，默认 `info`）；返回 `201` `AnnouncementItem`；未知会议返回 `404` |
| `POST /api/v1/conferences/{code}/ai/ask` | 公开 | 保留 `answer`、`sources[]`、`mode`（`offline_grounded` / `llm_augmented`），新增 `source_cards[]`（`{kind, title, detail, ref_id}`，`kind`: `conference`/`session`/`registration_stats`/`material`/`announcement`）与 `fallback_reason`（`str | None`）。先构造离线有据答案与来源卡片；若配置 `CONFMIND_LLM_API_KEY` 则调用 OpenAI 兼容 `/chat/completions`（仅传脱敏会议数据，严禁传递参会者 `contact`），超时或失败自动回退离线模式并记录 `fallback_reason` |
