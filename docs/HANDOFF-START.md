# 新对话启动交接蓝图（ConfMind 智会通）

## 1. 背景与迁移原因

原项目 `CampusMind 校园智答`（`D:\Univeristy`）按原方案“可自主细化”做成了通用校园生活管家。2026-12-26 正式群通知收紧口径：**必须严格从 4 个限定选题中选择一个**。团队拍板选择 **选题 3「学术会议会务服务系统」**，并新建独立本地目录 `D:\ConfMind` 与公开 GitHub 仓库 `https://github.com/Katercong/ConfMind` 开展干净重构，**不保留任何原校园管家业务代码**。

## 2. 当前 v0.1 脚手架已就绪内容

- **通用视觉资产（只读迁移自原项目）**：
  - Web 紫霄建筑插画与吉祥物：`frontend/public/campus/`（日间/夜间双图自动切换）
  - 小程序底栏双主题图标与吉祥物：`miniprogram/src/static/`
  - 4 套 Web 皮肤（默认 `scholar` 闽派书院 / `sky` / `cream` / `midnight` 书院夜灯）与小程序双主题 CSS 变量
- **可运行后端（`confmind/`）**：
  - FastAPI + SQLite WAL + 外键约束，已建 7 张核心表（`conferences`、`sessions`、`registrations`、`checkins`、`materials`、`announcements`、`ai_messages`）
  - 幂等写入演示会议 `PTU-2026`（`2026 PTU 人工智能与软件工程学术研讨会`，`is_demo=1`，全部虚构数据）
  - 已实现健康检查、会议列表、会议总览、防重复报名（`409`）、幂等核销签到、资料列表、离线有据 AI 会务问答
  - 后端单测（`tests/test_health_and_overview.py`）覆盖上述链路与 `PTU` 校名合规扫描
- **可构建 Web 工作台脚手架（`frontend/`）**：React 19 + Vite 6 + Tailwind v4 + TypeScript，已接通总览 KPI、4 套主题切换、议程展示、快速核销签到、资料列表与 AI 问答
- **可构建小程序脚手架（`miniprogram/`）**：Uni-app Vue 3 + Tailwind 3 + `weapp-tailwindcss`，4 个标签页（首页/议程/签到/资料与问答），已带 `tests/logic.test.mjs` 纯逻辑单测
- **规范与契约**：[AGENTS.md](../AGENTS.md)、[README.md](../README.md)、[competition-requirements.md](competition-requirements.md)、[spec-v1.md](spec-v1.md)

## 3. 分阶段开发路线图（建议在新对话按序推进）

### Phase 1 · 后端完整闭环与并发加固
1. 补齐主办方端 CRUD：创建会议、议程增删改、报名列表筛选、报名状态变更、资料发布与下载计数、公告发布。
2. 补齐实用会务能力：签到二维码 PNG 生成接口、参会与签到核对 CSV 花名册导出、主办方口令校验（轻量 Demo 安全边界，默认环境变量可配）。
3. 增强 AI 会务问答：保持离线有据问答兜底，增加可选 OpenAI 兼容 LLM 接入与引用来源卡片。
4. 补充单元测试与多线程并发签到/重复报名压测，确保 `pytest` 与 `ruff` 全绿。

### Phase 2 · Web 主办方工作台（主视觉演示端）
1. 拆分多视图工作台：会议总览看板（含签到率可视化）、议程编排管理、报名名单管理与 CSV 导出、现场扫码/输码核销签到台（带声音/状态反馈与实时列表）、资料分发与公告中心、AI 会务助手侧栏。
2. 补齐新增/编辑弹窗、空状态、加载态、异常重试态，以及明确的“虚构演示数据”角标。
3. 支持直接展示“参会端演示二维码 / 会议码 `PTU-2026`”，方便现场答辩双端联动。

### Phase 3 · 微信小程序参会端（随身补充端）
1. **会议首页**：展示大会主视觉、倒计时/地点、实时公告与一键在线报名表单（防连点与字段校验）。
2. **大会议程**：按专题/场地筛选，支持收藏“我的议程”并展示时间冲突提示。
3. **参会签到**：展示本人电子参会证与动态签到码二维码（`canvas` 渲染），支持扫码/手动查询核销状态。
4. **资料与问答**：按类别浏览/复制/打开会议资料（含下载计数），内置 AI 会务问答（可直接问议程时间、报告厅位置、签到规则和资料）。
5. 补齐主题切换（书院宣纸 / 书院夜灯）与 `test:logic` 全覆盖测试，并在微信开发者工具实测。

### Phase 4 · 竞赛交付打包
1. 参考 `D:\Univeristy\scripts\` 下的成熟自动化思路，按新项目重新编写演示视频分镜录制脚本（≤5 分钟、全程 `PTU`）与参数化 DOCX/PDF 作品说明文档生成脚本（严禁拷贝旧业务文案）。
2. 配置 Cloudflare Tunnel HTTPS 启动脚本供答辩现场评委访问 Web 端，准备微信小程序体验版二维码。
3. 审计干净源码压缩包（剔除 `data/`、`.env`、`node_modules/`、`.venv/`）与离线填写《参赛报名表》。

## 4. 关键提醒

- 严格遵守 [AGENTS.md](../AGENTS.md) 中的 `PTU` 校名红线，界面/代码/API/README 禁止出现 `莆田学院`。
- 每次改动后提交并推送至 `origin/main`，核实远端已包含最新提交。
- `D:\Univeristy` 原仓库仅作参考，不再往里提交新功能。
