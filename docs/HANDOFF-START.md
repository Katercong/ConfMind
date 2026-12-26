# 新对话启动交接蓝图（ConfMind 智会通）

## 1. 背景与迁移原因

原项目 `CampusMind 校园智答`（`D:\Univeristy`）按原方案“可自主细化”做成了通用校园生活管家。2026-12-26 正式群通知收紧口径：**必须严格从 4 个限定选题中选择一个**。团队拍板选择 **选题 3「学术会议会务服务系统」**，并新建独立本地目录 `D:\ConfMind` 与公开 GitHub 仓库 `https://github.com/Katercong/ConfMind` 开展干净重构，**不保留任何原校园管家业务代码**。

## 2. 当前已就绪内容（截至 Phase 4 全部完成）

### 2.1 Phase 1 后端完整闭环（已完成，提交 `d554c55`）

- **数据层与并发加固（`confmind/db.py`）**：
  - SQLite WAL + 外键约束，已建 **8 张核心表**（`conferences`、`sessions`、`registrations`、`checkins`、`materials`、`announcements`、`ai_messages`、`registration_audits`）。
  - 封装 `open_read_connection` 与 `write_transaction`（`BEGIN IMMEDIATE` + 有限抖动重试，并在 `finally` 强制关闭连接，避免 Windows 句柄泄漏与并发锁冲突）。
  - 幂等写入演示会议 `PTU-2026`（`2026 PTU 人工智能与软件工程学术研讨会`，`is_demo=1`，全部虚构数据）。
- **主办方轻量口令保护（`confmind/api.py`）**：
  - 支持 `X-Organizer-Token: <token>` 或 `Authorization: Bearer <token>`（直接比较 `request.headers.raw` 字节以兼容中文/非 ASCII 口令），采用 `secrets.compare_digest` 常量时间比较。
  - 口令解析优先级：显式参数 > 环境变量 `CONFMIND_ORGANIZER_TOKEN` > 默认演示口令 `ptu-demo-2026`。
  - 提供 `POST /api/v1/organizer/verify`；原有参会端 / v0.1 公共接口保持免口令兼容。
- **完整 REST API 能力（契约见 [spec-v1.md](spec-v1.md)）**：
  - 会议与议程：创建会议、议程筛选（`track` / `q`）与增删改（严格限定 `conference_code`，删除议程保留关联资料并将 `session_id` 置空）。
  - 报名管理与导出：筛选（`status` / `q`，转义 LIKE 通配符并注册确定性 `casefold` 支持 Unicode 与长词）、状态变更（`registered ↔ cancelled` 写入 `registration_audits`，已签到记录禁止取消返回 `409`）、UTF-8 BOM 防公式注入 CSV 导出（暴露 `Content-Disposition` 响应头）。
  - 二维码与核销：`confmind/qr.py` 使用纯 Python `qrcode` + `struct`/`zlib` 输出 8-bit 灰度 PNG（载荷 `CONFMIND:{code}:{checkin_code}`，响应头 `Cache-Control: no-store`、`X-Checkin-Code`，无需 Pillow/PyPNG）；`POST .../checkins` 兼容原始签到码与二维码载荷并严格幂等（跨会议二维码返 `404`）。
  - 资料与公告：发布资料（校验 `file_url` 安全前缀与 `session_id` 归属）、原子自增 `download_count`、公告查询与发布。
  - 增强 AI 会务问答（`confmind/ai.py`）：保留离线有据模式并新增 `source_cards[]`；配置 `CONFMIND_LLM_API_KEY` 后可调用 OpenAI 兼容接口增强，请求前通过 NFKC 归一化与零宽字符剥离隐藏参会者 `contact` PII，超时/异常/违规文本自动回退离线模式并记录 `fallback_reason`。
- **验证基线**：`uv run pytest -q`（**32 passed**，含 16 线程并发签到、12 线程重复/唯一报名、16 线程资料下载、取消 vs 签到竞态及 Codex 对抗式审查 TDD 修复）+ `uv run ruff check confmind tests` 零报错 + `PTU` 校名合规扫描全绿。

### 2.2 前端交互产品原型 v2.2（已定稿，提交 `15fc765`）

- **离线可交互原型文件**：[docs/prototypes/frontend-prototype.html](prototypes/frontend-prototype.html)（已修复弹出层 `×` 与内部按钮点击被内联 `stopPropagation()` 拦截的问题，可作为 Phase 2 / Phase 3 的直接视觉与交互规格基准）。
- **已确认锁定的 Web 端设计决策（来自 `/grill-me` 与实操评审）**：
  1. **视觉与 4 套皮肤**：保留 4 套皮肤（默认 `scholar` 闽派书院 / `sky` 晴空玻璃 / `cream` 暖阳手账 / `midnight` 书院夜灯），融合 `lucianlabs.dev/uxui-prompt` 触感壳层（外层画布留白 + `22px` 主面板 + `20px` 卡片 + 极细 `1px` 描边 + `max-width: 1240px` 居中对齐 + 底部留白防悬浮胶囊遮挡）。
  2. **顶部横向弹簧导航栏**（已明确放弃左侧悬浮栏）：5 个分栏（总览看板 / 议程编排 / 报名名单 / 核销签到台 / 资料与公告）横排居中对齐，选中高亮块带水平 FLIP 弹簧滑动动效，移动端横向平滑滚动；「虚构模拟数据」提示低调置于导航栏右侧。
  3. **总览「居中放大悬浮交互看板」**：在总览看板内点击 KPI 卡片、功能按钮（核销/议程/报名/资料/公告）或列表条目时，直接在总览上方缩放弹出宽幅交互看板（`min(960px, 95vw)`），操作后背后总览 KPI 与签到率圆环实时同步更新；看板右上角提供「展开为独立分栏」与 `90°` 旋转关闭按钮（支持 `Esc` 与直接点击遮罩关闭）。
  4. **全套丝滑动效**：弹簧滑动指示块（FLIP）、卡片悬停微放大/按压回弹、交错入场动画、打孔电子票据 + 首次核销「已核销」朱砂印章落印动画（配可选 Web Audio 提示音）、底部毛玻璃 `Ctrl+K` 快捷命令胶囊（聚焦展宽，搜参会人/议程/快捷操作）、右下角堆叠弹簧 Toast（最多 3 条、悬停展开并暂停倒计时、自绘勾选图标）。严禁 `transition: all`，必须尊重 `prefers-reduced-motion`。
  5. **Muse 风格 Web AI 助手侧栏（「智会 Muse」）**：带呼吸边距的 `24px` 圆角悬浮侧栏、专属星辉头像与脉动在线点、「文档」精读模式（无气泡）与「加宽 / 收窄」（`468px ↔ 620px`）切换、当前视图上下文挂载胶囊（可独立开关签到统计 / 议程 / 资料 / 公告检索范围）、欢迎态实时会务态势卡 + 2×2 Spaces 快捷空间（签到态势速报 / 议程与冲突巡检 / 草拟会务公告 / 资料与会场指引）、检索轨迹条、内嵌进度条/冲突提醒/来源跳转卡片、**Human-in-the-Loop 公告草稿人工审批卡片**（经主办方口令批准后调用 `POST .../announcements` 正式发布）、多行悬浮输入栏（`Enter` 发送、`Shift+Enter` 换行、精简 / 答辩详述风格、模拟回退开关）。
- **小程序参会端联动原型**：已包含 4 标签页（首页在线报名防重、议程收藏与时间重叠冲突提示、电子参会证二维码与朱砂落印同步、资料查阅与 AI 问答）及宣纸 / 夜灯双主题。

### 2.3 Phase 2 Web 主办方工作台生产代码（已完成，提交 `c57ecb8` / `ecd9794` / `1ee7db9`）

- **Phase 2.1 · 壳层、皮肤、API 客户端与口令体系（提交 `c57ecb8`）**：
  - 拆分 `frontend/src/` 模块目录（`types.ts`、`theme.ts`、`api/client.ts`、`components/`），`api/client.ts` 覆盖全部 21 个 REST 接口且 `X-Organizer-Token` 仅随受保护接口发送，提供 CSV `Content-Disposition` 文件名解析与二维码 URL 构造。
  - 落地 4 套皮肤 + Lucian 触感壳层（零 `transition: all`、`prefers-reduced-motion`）、`TopBar`、居中顶部横向 FLIP 弹簧导航（`SpringNavBar` / `SpringSegment`）、会议切换与新建弹窗（`CreateConferenceModal`）、主办方口令解锁弹窗与会话复验（`UnlockModal`）、4 种界面态（`StatePanels`）、堆叠弹簧 Toast（`ToastStack`，最多 3 条且悬停暂停倒计时与进度条）；新增 `frontend/tests/logic.test.mjs`。
- **Phase 2.2 · 总览看板、4 大居中悬浮交互看板与业务闭环（提交 `ecd9794`）**：
  - `OverviewBoard.tsx`：集成紫霄日/夜建筑插画（`/campus/`）、会议码一键复制与 `qrcode` 实时生成的参会端演示二维码、4 个可点击 KPI 卡片、132×132 SVG 签到率环形图、身份分布条、近期议程与最新公告/资料速览（全程不展示 `contact` PII）。
  - 居中放大悬浮交互看板（`ModalFrame width="lg"`，右上角支持「展开为独立分栏」与 `90°` 旋转关闭，禁内联 `stopPropagation()`），与独立分栏复用同一套 4 大业务面板：
    - `AgendaPanel.tsx`：专题/关键词筛选、新增/编辑/删除（提示删除议程保留关联资料并将 `session_id` 置空）。
    - `RegistrationsPanel.tsx`：未解锁态隐私屏蔽、公开在线报名防 `409`、解锁后筛选/搜索、审计状态变更（已签到锁定不可取消）、携带口令的真实 CSV 下载、真实 `/qrcode` PNG 打孔电子票据弹窗（可一键跳转核销台）。
    - `CheckinPanel.tsx`：兼容 `CF-XXXXXX` 与 `CONFMIND:` 扫码载荷、核销方式/工位设置、Web Audio 提示音开关、快捷测试样本与 `CF-999999` 报错测试样本、打孔电子票据 + 首次核销朱砂「已核销」落印动画与实时核销流水。
    - `MaterialsPanel.tsx`：分类筛选、安全 URL 前缀校验并关联议程发布资料、下载计数原子自增、发布与高亮重要公告。
  - 新增纯工具模块 `frontend/src/utils/format.ts`（身份分布、标签映射、核销码规范化、安全 URL 与时间校验、CSV 下载、Web Audio 提示音）。
- **Phase 2.3 · 智会 Muse AI 侧栏、底部 `Ctrl+K` 胶囊与文档同步（提交 `1ee7db9`）**：
  - `MuseSidebar.tsx`：24px 圆角带呼吸边距右侧悬浮抽屉、星辉头像与脉动在线点、`文档`无气泡精读模式、`468px ↔ 620px` 宽窄切换、当前视图上下文挂载栏与 4 个可开关检索范围胶囊、欢迎态实时会务态势卡（含进度条与冲突巡检）+ 2×2 Spaces、真实调用 `POST .../ai/ask`（展示检索轨迹、`mode`、`fallback_reason`、内嵌进度条、冲突提醒与最多 4 张可跳转看板的来源卡片）。
  - **Human-in-the-Loop 公告草稿人工审批卡片**：支持内联编辑标题、重要程度与正文，经主办方口令校验后直连 `POST .../announcements` 正式发布并即时刷新总览。
  - `CommandPill.tsx`：独立 `memo` 底部毛玻璃 `Ctrl+K` 快捷命令胶囊（聚焦 `392px → 500px`，支持 `↑`/`↓`/`Enter`/`Esc`，仅展示脱敏信息并内置唤起 Muse 按钮）；纯逻辑模块 `frontend/src/utils/muse.ts`；同步更新 [README.md](../README.md)。
- **Phase 2 真实浏览器 E2E 验收与视觉精修（已完成，提交 `3980600`）**：
  - 使用独立临时 SQLite 数据库启动前后端服务，在真实浏览器中全量通过 6 大功能链路（初始加载与 `PTU` 合规、4 套皮肤与日夜插画切换、总览缩放弹出层与展开独立分栏、口令解锁 + 议程 CRUD + 报名防 `409` + 真实二维码 PNG + 审计状态变更 + CSV 导出 + 核销幂等与朱砂落印 + 资料下载计次、智会 Muse 问答与人工审批发公告、底部 `Ctrl+K` 胶囊脱敏搜索）。
  - 发现并修复 6 项视觉/布局瑕疵：`SpringSegment` 选中态 `aria-checked`/`data-active` 文字对比度、`ModalFrame` 通过 `createPortal(..., document.body)` 脱离祖先层叠上下文并提升遮罩层级、`AgendaPanel` 弹窗表格列宽收敛消除横向裁切、`.cm-hero` 改为单栏 `display: block` 释放主标题宽度、`CommandPill` 占位符与宽度适配、顶栏主题切换过渡缩短至 `120ms`；补充 2 项回归单测并完成浏览器复测全绿。

### 2.4 Phase 3 微信小程序参会端（已完成，H5 与真机实测通过）

- **核心模块（`miniprogram/src/`）**：
  - 新增 `types.ts`、`services/api.ts`（统一封装 `uni.request` 与错误码提取）、`composables/useTheme.ts`（宣纸/夜灯双主题持久化与底栏/导航栏同步，H5 端通过 `#ifdef H5` 修正 `/static/tabbar/` 绝对路径）、`composables/useConferenceStore.ts`（跨 4 页共享状态、脱敏名录、收藏持久化与核销状态变更落印触发）及 `utils/logic.d.ts`。
  - 扩充 `utils/logic.js` 纯函数：二维码载荷解析与构造、议程多维筛选与收藏时间重叠冲突检测、资料分类与安全 URL 校验、报名表单校验、`sanitizePublicAttendee` 彻底剥离 `contact` PII。
- **4 个完整标签页**：
  - `pages/home/index.vue`：会议主视觉与紫霄吉祥物、切换会议、实时统计与公告、在线报名防连点及 `409` 重复拦截，成功后一键跳转电子参会证。
  - `pages/agenda/index.vue`：全部/收藏分段切换、关键词搜索、专题筛选、摘要展开、收藏持久化及时间重叠冲突醒目提示。
  - `pages/checkin/index.vue`：打孔电子参会证、纯 JS `QRCode.create` + `uni.createCanvasContext` 绘制真可扫二维码（深浅双主题均保持白底静区）、朱砂「已核销」落印动画、脱敏参会人切换与快捷核销（兼容 `CF-XXXXXX` 与 `CONFMIND:` 载荷，已修正重复句号标点）。
  - `pages/materials/index.vue`：快捷提问芯片、离线有据/云端增强 AI 会务问答与 `source_cards[]` 依据卡、资料分类筛选及原子下载计次与安全链接复制。
- **最新验证基线**：`uv run pytest -q`（**32 passed**）、`uv run ruff check confmind tests`（All checks passed）、`npm --prefix frontend run test:logic`（**27 passed**）、`npm --prefix frontend run build` 通过、`npm --prefix miniprogram run test:logic`（**12 passed**，含零 `transition: all`、`prefers-reduced-motion`、H5 底栏路径修复及 `PTU` 合规扫描）+ `build:h5` + `build:mp-weixin` 全部通过。
- **实测结果**：H5 端（`127.0.0.1:5174`）已完成真实浏览器 4 页联调与底栏图标/主题秒切复测全绿，微信小程序端已由用户完成真机实测确认通过；受限于当前演示库默认 4 场议程时间互不重叠，「时间冲突提醒」已通过单测覆盖，现场演示前可在 Web 端新增一场重叠议程展示。

### 2.5 Phase 4 竞赛交付打包（已完成）

- **核心自动化脚本（`scripts/`，零新增 Python 第三方依赖）**：
  - `scripts/cdp_client.py`：纯标准库 RFC6455 WebSocket Chrome/Edge 无头 CDP 客户端、节流帧录制器与独立临时 SQLite 双端服务托管器（Web + 小程序 H5 静态资源 + FastAPI API）。
  - `scripts/public_demo.py` 与 `scripts/start_public_demo.ps1`：答辩现场一键托管 `frontend/dist` 与后端 API，支持 `--check-only` 环境预检与自动拉起 `cloudflared` 临时 HTTPS 隧道（若未安装则给出清晰本地访问地址与安装提示）。
  - `scripts/package_source.py`：仅打包干净源码与核心文档（自动剔除 `data/`、`.env`、`node_modules/`、`.venv/`、`outputs/`、`work/`、`dist/`），内置禁用校名、遗留名称、真实密钥模式与压缩包内容自动审计。
  - `scripts/build_submission_doc.py`：纯 Python OpenXML `.docx` 生成器 + 实时 CDP 截取双端界面高清图 + 调用本机 LibreOffice 导出 `.pdf`，全程支持 `--class-name`、`--leader-name`、`--project-name` 参数化命名且零外部模板依赖。
  - `scripts/demo_video/`（`script_data.py`、`tts_gen.py`、`bgm_gen.py`、`cards.py`、`capture.py`、`compose.py`、`run_all.py`）：全自动 6 阶段演示视频流水线（中文配音支持 `edge-tts` 与本机 Windows SAPI 自动回退、五声音阶轻音乐合成、1920×1080 标题/片尾与双端画框卡、实时 Web + 小程序 H5 互动录屏、ASS 硬字幕与音频混音合成、ffprobe 质检与 4×3 接触表）。
- **测试与产物验证**：
  - 新增 `tests/test_phase4_delivery.py`（5 项测试覆盖源码打包白名单/敏感文件阻断/校名与密钥审计拦截、DOCX 最小有效包生成与合规检查、视频分镜脚本与 `public_demo --check-only`）；后端 `uv run pytest -q` 共 **37 passed**，`uv run ruff check confmind tests scripts` 全绿。
  - 本机实跑已产出并核验以下示例交付物（均位于 `.gitignore` 忽略的 `outputs/` 目录，未污染 Git）：
    - `outputs/submission/演示班级-演示队长-智会通ConfMind/演示班级-演示队长-智会通ConfMind-源码.zip`（113 个文件，合规审计 `[PASS]`）
    - `outputs/submission/演示班级-演示队长-智会通ConfMind/演示班级-演示队长-智会通ConfMind-作品说明文档.docx` 与 `.pdf`
    - `outputs/demo-video/ConfMind-Demo.mp4`（`202.17s` / `1920x1080` / H.264 + AAC，低于 5 分钟上限）、`outputs/demo-video/subtitles/ConfMind-Demo.srt` 与 `outputs/demo-video/qa-contact-sheet.jpg`。

### 2.6 通用资产与构建脚手架

- **视觉资产**：Web 紫霄建筑插画与吉祥物（`frontend/public/campus/`，日/夜双图）、小程序底栏双主题图标与吉祥物（`miniprogram/src/static/`）。
- **基础脚手架与测试**：`frontend/`（React 19 + Vite 6 + Tailwind v4 + TypeScript，已含 `frontend/tests/logic.test.mjs` 27 项逻辑与合规单测）与 `miniprogram/`（Uni-app Vue 3 + Tailwind 3 + `weapp-tailwindcss`，12 项逻辑与合规单测）当前均可正常通过构建与单测；`README.md` 已同步至 Phase 4。
- **规范与契约**：[AGENTS.md](../AGENTS.md)、[README.md](../README.md)、[competition-requirements.md](competition-requirements.md)、[spec-v1.md](spec-v1.md)

## 3. 分阶段开发路线图（Phase 1–4 全部完成）

### Phase 1 · 后端完整闭环与并发加固（已完成）
- 详见第 2.1 节；已提交并推送 `d554c55`。

### Phase 2 · Web 主办方工作台（已完成并浏览器验收，提交 `c57ecb8` / `ecd9794` / `1ee7db9` / `3980600`）
- **Phase 2.1–2.3（已完成）**：4 套皮肤、TopBar、居中横向 FLIP 弹簧导航、API 客户端与口令体系、总览看板与 4 大居中放大悬浮交互看板、智会 Muse AI 侧栏（含公告草稿人工审批直发）及 `Ctrl+K` 快捷命令胶囊。
- **浏览器 E2E 验收与视觉精修（已完成，提交 `3980600`）**：6 大功能链路实测全通，修复 6 项视觉/层叠瑕疵并完成复测。

### Phase 3 · 微信小程序参会端（已完成，H5 与真机实测通过）
- 已完成 4 个完整标签页、宣纸/夜灯双主题（含底栏图标联动）、纯 JS `canvas` 真可扫电子参会证、朱砂落印同步、议程收藏与重叠冲突提醒、在线报名防重、资料下载计次与 AI 有据问答；`test:logic` 12 项 + 双端构建 + H5 浏览器与微信真机实测全部通过。

### Phase 4 · 竞赛交付打包（已完成）
- 已完成 `scripts/` 全套交付工具链（公网演示脚本、干净源码打包审计、参数化 DOCX/PDF 说明文档、≤5 分钟 1080p 演示视频流水线）与 5 项自动化测试，并在本地 `outputs/` 实跑验收全部交付产物。
- **赛前人工收尾清单（严禁将真实个人信息提交至 Git）**：
  1. 用真实班级与队长姓名重跑 `package_source` 与 `build_submission_doc` 产出最终提交包。
  2. 离线填写《参赛报名表》并与最终 DOCX/PDF、演示视频、源码 ZIP 一并归档提交。
  3. 若答辩现场需要公网 HTTPS 访问 Web 端，先安装 `cloudflared` 后运行 `./scripts/start_public_demo.ps1`，并提前在微信公众平台准备好体验版二维码。

## 4. 关键提醒

- 严格遵守 [AGENTS.md](../AGENTS.md) 中的 `PTU` 校名红线，界面 / 代码 / API / README / 原型禁止出现禁用中文校名。
- 每次改动完成以及每完成一次阶段性任务（Phase / 子阶段 / 原型里程碑），都必须立即 commit 并推送至 `origin/main`，核实远端已包含最新提交。
- 前端开发（Web 工作台与微信小程序端）进入新阶段或重大页面改造前，须先产出可交互产品原型供用户审阅确认，确认后再开展 React / Uni-app 生产代码实现与联调（Phase 2 原型已定稿，Phase 3 若有大改请先确认原型）。
- 后端如需补充接口或并发加固，可继续与本地 Codex CLI 协作（遵循 `codex-workflow.md`：锁契约 → TDD 抓漏 → 全绿验收）。
- `D:\Univeristy` 原仓库仅作参考，不再往里提交新功能。
