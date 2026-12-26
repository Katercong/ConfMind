# 新对话启动交接蓝图（ConfMind 智会通）

## 1. 背景与迁移原因

原项目 `CampusMind 校园智答`（`D:\Univeristy`）按原方案“可自主细化”做成了通用校园生活管家。2026-12-26 正式群通知收紧口径：**必须严格从 4 个限定选题中选择一个**。团队拍板选择 **选题 3「学术会议会务服务系统」**，并新建独立本地目录 `D:\ConfMind` 与公开 GitHub 仓库 `https://github.com/Katercong/ConfMind` 开展干净重构，**不保留任何原校园管家业务代码**。

## 2. 当前已就绪内容（截至 Phase 4 及 Web v2 / 视频音色统一全部完成）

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

### 2.2 前端交互产品原型 v2.3（已定稿并获批，最新提交 `c76222d`）

- **离线可交互原型文件**：[docs/prototypes/frontend-prototype.html](prototypes/frontend-prototype.html)（已完成 v2 顶栏与 Bento 总览重构并通过用户审阅批准，零内联 `stopPropagation()`、零 `transition: all`，1440×900 实测无溢出）。
- **已确认锁定的 Web 端设计决策（来自多轮 `/grill-me` 与实操评审）**：
  1. **视觉与 4 套皮肤**：保留 4 套皮肤（默认 `scholar` 闽派书院 / `sky` 晴空玻璃 / `cream` 暖阳手账 / `midnight` 书院夜灯），融合 `lucianlabs.dev/uxui-prompt` 触感壳层（外层画布留白 + `22px` 主面板 + `20px` 卡片 + 极细 `1px` 描边 + `max-width: 1280px` 居中对齐 + 底部留白防悬浮胶囊遮挡）；「虚构模拟数据 · 隐私隔离已开启」提示低调置于工作区底部页脚。
  2. **64px 单行极简粘性顶栏 + 2×2 视觉主题色板弹出层**：将原先多行堆叠头部收敛为单行 `64px` 粘性顶栏（外含 10px 悬浮顶距），合并品牌标识 + 会议切换弹出层（含底部 `+ 新建学术会议`）+ 5 项居中 FLIP 弹簧导航（总览看板 / 议程编排 / 报名名单 / 核销签到台 / 资料与公告）+ 右侧紧凑主题色板触发按钮（点击展开 2×2 视觉预览卡切换 4 套皮肤）+ 口令锁 + 刷新图标 + `智会 Muse` 主入口按钮；所有弹出层统一支持点击外部与 `Esc` 关闭。
  3. **总览非对称双栏 Bento Hero + 居中放大悬浮交互看板**：上半区改用左/右双栏 Bento 布局——左侧为轻量化紫霄氛围会议卡片（带浅建筑背景、会议码/状态/演示标签、紧凑二维码弹出层，彻底移除原先 4 个重复纯文字按钮），右侧为 **2×2 实时态功能微预览卡**（议程编排、报名审核、带 SVG 签到率环的现场核销、资料与公告，点击直达对应分栏）；同时保留下方 KPI/列表点击触发的居中放大悬浮交互看板（`min(960px, 95vw)`，右上角支持「展开为独立分栏」与 `90°` 旋转关闭）。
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
  - 使用独立临时 SQLite 数据库启动前后端服务，在真实浏览器中全量通过 6 大功能链路，发现并修复 6 项视觉/层叠瑕疵（`SpringSegment` 对比度、`ModalFrame` Portal、`AgendaPanel` 表格列宽、`.cm-hero` 宽度、`CommandPill` 占位符与顶栏主题切换过渡）。
- **Web v2 顶栏瘦身与 Bento 总览升级（已完成，提交 `c76222d`）**：
  - 新增 `frontend/src/utils/overview.ts`（`buildBentoMetrics` 纯指标聚合）与 `frontend/src/components/Icons.tsx`（`ArchBackdropSvg`、`MiniRingSvg`），重构 `TopBar.tsx`、`SpringNavBar.tsx`、`OverviewBoard.tsx`、`App.tsx` 与 `index.css`，落地 64px 单行极简顶栏（含会议切换/新建弹窗与右侧 2×2 视觉主题色板弹出层）、非对称双栏 Bento Hero（紫霄氛围会议卡 + 2×2 实时态功能微预览卡）及底部工作区页脚。
  - 全量补齐稳定 `data-testid` 交互钩子（`conference-switcher-btn`、`conference-create-btn`、`nav-tab-*`、`theme-palette-btn`、`theme-option-*`、`organizer-lock-btn`、`refresh-btn`、`open-muse-btn`、`overview-qr-trigger`、`overview-qr-popover`、`bento-card-*`）；`frontend/tests/logic.test.mjs` 扩充至 **30 项全绿**，经 Chrome CDP 在 `1440×900` 与 `1280×800` 双视口实测无水平溢出、顶栏单行不折行、全部弹窗与跳转交互正常。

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

### 2.5 Phase 4 竞赛交付打包与音画升级（已完成，提交 `6232733` / `c76222d`）

- **核心自动化脚本（`scripts/`，零新增 Python 第三方依赖）**：
  - `scripts/cdp_client.py`：纯标准库 RFC6455 WebSocket Chrome/Edge 无头 CDP 客户端（新增 `move_click_selector`、`wait_for_js`、`DOM.enable` 及 `set_file_input_files`）、节流帧录制器与独立临时 SQLite 双端服务托管器（Web + 小程序 H5 静态资源 + FastAPI API）。
  - `scripts/public_demo.py` 与 `scripts/start_public_demo.ps1`：答辩现场一键托管 `frontend/dist` 与后端 API，支持 `--check-only` 环境预检与自动拉起 `cloudflared` 临时 HTTPS 隧道（若未安装则给出清晰本地访问地址与安装提示）。
  - `scripts/package_source.py`：仅打包干净源码与核心文档（自动剔除 `data/`、`.env`、`node_modules/`、`.venv/`、`outputs/`、`work/`、`dist/`），内置禁用校名、遗留名称、真实密钥模式与压缩包内容自动审计。
  - `scripts/build_submission_doc.py`：纯 Python OpenXML `.docx` 生成器 + 实时 CDP 截取新版 Web v2 与小程序双端界面高清图 + 调用本机 LibreOffice 导出 `.pdf`，全程支持 `--class-name`、`--leader-name`、`--project-name` 参数化命名且零外部模板依赖，文档正文已与 64px 单行顶栏 + 2×2 主题色板 + Bento 总览保持一致。
  - `scripts/demo_video/`（`script_data.py`、`tts_gen.py`、`bgm_gen.py`、`cards.py`、`capture.py`、`compose.py`、`run_all.py`）：全自动 6 阶段演示视频流水线。已完成 **逐句节拍音画对齐重构与通俗化改造**（`9` 幕、`21` 句、`100% edge-tts zh-CN-YunxiNeural +2%`）：彻底去除后端术语（幂等、SQLite WAL、409、外键、BOM 等），新增「左文右机·步骤导览」单屏小程序版式（`mobile`），保留单双屏混切并在两处跨端高潮（核销落印同步、Muse 公告审批推送）启用真实双浏览器并发同屏录制；第 5 幕 `05_dual_checkin` 已升级为实时下载后端真实参会证二维码并通过 `set_file_input_files` 交由 `jsQR` 现场解码落印 `二维码扫码`、二次点击防重拦截及小程序滚动展示 `扫一扫核销（工作人员）`（本轮重合成 `05_dual_checkin` `b0`/`b1` 共 2 句），同时修复 Uni-app H5 `fill_by_placeholder` 与 `move_click_text`（`uni-button` 最内层元素命中）缺陷，以及字幕底部安全边距与陈旧 BGM 时长校验。
- **双端扫码核销增强（Web + 微信小程序）**：
  - Web 核销台（`frontend/`，新增 `jsqr ^1.4.0` 与 `src/utils/qrScanner.ts`）：支持实时摄像头扫码（`BarcodeDetector` + `jsQR` 降级与 2.5s 冷却防抖）、`识别二维码图片` 本地图片解析、以及 `扫码枪连扫` 连续模式（提交后自动清空并聚焦）。
  - 小程序核销页（`miniprogram/`）：新增工作人员原生 `uni.scanCode` `扫一扫核销（工作人员）`、`连续扫码` 开关（核销成功后自动排队下一轮扫码）与 H5 端降级提示（`#ifdef H5` 保护）。
- **最新全仓库验证基线与实跑产物**：
  - 全仓库 7 项校验（含 **Codex `gpt-6.3-astra` 全栈交叉审查与 14 组 TDD 缺陷修复** 及本轮双端扫码单测）：后端 `pytest`（**72 passed**，其中 `tests/test_phase4_delivery.py` **13 passed**）、`ruff check confmind tests scripts`（All checks passed）、Web `test:logic`（**74 passed**，含 `frontend/tests/panels.test.mjs` 与 `qrScanner` / `CheckinPanel` 扫码单测）+ `build`、小程序 `test:logic`（**29 passed**，含 `parseScannedQrResult` 与 `handleScanCheckin` 扫码单测）+ `build:h5` + `build:mp-weixin`（累计 **175 项自动化测试**）。
  - Codex 本轮已修并由单测验证的核心加固包括：公开 `overview`/`checkins` 剥离 `contact` PII、AI 请求/离线/云端/来源卡片/留痕全链路脱敏、Muse 异步草稿绑定 `conferenceCode` 与同帧连点防重、Web/小程序切会请求序号保护与签到码缓存隔离、运行期 `401` 统一锁定解锁、全局刷新同步报名名单、Muse 发布成功与看板刷新失败解耦、按资料 ID 独立防连点、已取消票据禁用二维码与核销、删除议程清理失效收藏、双端时间重叠解析统一、非法结构化日期/`sort_order > 9999`/资料安全 URL 校验统一、Muse 草稿标题正文长度裁剪、`CF-999999` 永久排除出随机码范围。
  - 暂缓项（待后续按需评估，本轮未改动既有契约文档）：非演示会议 `409` 旧码与公开核销边界、Muse 检索范围后端透传字段、小程序注册校验与后端最小长度边界对齐、合规红线文档原文与中文口令请求头编码统一。
  - 本机实跑已产出并核验以下示例交付物（均位于 `.gitignore` 忽略的 `outputs/` 目录，未污染 Git）：
    - `outputs/submission/班级-队长姓名-智会通ConfMind/班级-队长姓名-智会通ConfMind-源码.zip`（115 个文件，2,342,170 bytes，合规审计 `[PASS]`）
    - `outputs/submission/班级-队长姓名-智会通ConfMind/班级-队长姓名-智会通ConfMind-作品说明文档.docx`（816,893 bytes）与 `.pdf`（1,366,157 bytes）
    - `outputs/demo-video/ConfMind-Demo.mp4`（`durationSec=207.12` / `sizeBytes=15918091` ≈ `15.18 MB` / `1920x1080` / H.264 + AAC / `under5Min=true` / 全程 `21/21` 句 `edge-tts` `zh-CN-YunxiNeural` `+2%`）、`outputs/demo-video/subtitles/ConfMind-Demo.srt` 与 `outputs/demo-video/qa-contact-sheet.jpg`；Scene 05 2×2 抽检确认 `CONFMIND:PTU-2026:CF-446863` 实时解码落印 `二维码扫码` + `已核销`、二次点击防重提示、Web 总览环 `50% 2/4` 与小程序 `扫一扫核销（工作人员）` 均清晰无字幕遮挡（注：手机端滚动展示扫码按钮时，已核销票据已滚出该帧视口）。

### 2.6 通用资产与构建脚手架

- **视觉资产**：Web 紫霄建筑插画与吉祥物（`frontend/public/campus/`，日/夜双图）、小程序底栏双主题图标与吉祥物（`miniprogram/src/static/`）。
- **基础脚手架与测试**：`frontend/`（React 19 + Vite 6 + Tailwind v4 + TypeScript，含 `frontend/tests/logic.test.mjs` **30 项**逻辑与合规单测）与 `miniprogram/`（Uni-app Vue 3 + Tailwind 3 + `weapp-tailwindcss`，**12 项**逻辑与合规单测）均通过构建与单测；`README.md` 已同步至 Phase 4 与 Web v2。
- **规范与契约**：[AGENTS.md](../AGENTS.md)、[README.md](../README.md)、[competition-requirements.md](competition-requirements.md)、[spec-v1.md](spec-v1.md)

## 3. 分阶段开发路线图（Phase 1–4 及 Web v2 / 视频音色统一全部完成）

### Phase 1 · 后端完整闭环与并发加固（已完成）
- 详见第 2.1 节；已提交并推送 `d554c55`。

### Phase 2 · Web 主办方工作台与 v2 交互精修（已完成并验收，提交 `c57ecb8` / `ecd9794` / `1ee7db9` / `3980600` / `c76222d`）
- **Phase 2.1–2.3（已完成）**：4 套皮肤、居中横向 FLIP 弹簧导航、API 客户端与口令体系、总览看板与 4 大居中放大悬浮交互看板、智会 Muse AI 侧栏（含公告草稿人工审批直发）及 `Ctrl+K` 快捷命令胶囊。
- **浏览器 E2E 验收与 Web v2 升级（已完成）**：先完成 6 大业务链路 E2E 与 6 项视觉修复（`3980600`），随后完成原型审批驱动的 Web v2 改版（`c76222d`）：64px 单行极简粘性顶栏、2×2 视觉主题色板弹出层与非对称双栏 Bento 总览，1440×900 / 1280×800 双视口无溢出实测全绿。

### Phase 3 · 微信小程序参会端（已完成，提交 `a54c99e`，H5 与真机实测通过）
- 已完成 4 个完整标签页、宣纸/夜灯双主题（含底栏图标联动）、纯 JS `canvas` 真可扫电子参会证、朱砂落印同步、议程收藏与重叠冲突提醒、在线报名防重、资料下载计次与 AI 有据问答；`test:logic` 12 项 + 双端构建 + H5 浏览器与微信真机实测全部通过。

### Phase 4 · 竞赛交付打包与成片终检（已完成，提交 `6232733` / `c76222d`）
- 已完成 `scripts/` 全套交付工具链（公网演示脚本、干净源码打包审计、参数化 DOCX/PDF 说明文档、≤5 分钟 1080p 统一音色演示视频流水线）与 10 项自动化测试，并在本地 `outputs/` 实跑验收全部新版交付产物。
- **赛前人工收尾清单（严禁将真实个人信息提交至 Git）**：
  1. 人工试听播放 `outputs/demo-video/ConfMind-Demo.mp4`（确认全程 `zh-CN-YunxiNeural` 音色与 Web v2 新界面画面观感），并抽查 `outputs/submission/` 下新版 PDF 排版与配图。
  2. 用真实班级与队长姓名重跑 `python -m scripts.package_source --class-name ... --leader-name ...` 与 `python -m scripts.build_submission_doc --class-name ... --leader-name ...` 产出最终提交包。
  3. 离线填写《参赛报名表》并与最终 DOCX/PDF、演示视频、源码 ZIP 一并归档提交。
  4. 若答辩现场需要公网 HTTPS 访问 Web 端，先安装 `cloudflared` 后运行 `./scripts/start_public_demo.ps1`，并提前在微信公众平台准备好体验版二维码。

## 4. 关键提醒

- 严格遵守 [AGENTS.md](../AGENTS.md) 中的 `PTU` 校名红线，界面 / 代码 / API / README / 原型禁止出现禁用中文校名。
- 每次改动完成以及每完成一次阶段性任务（Phase / 子阶段 / 原型里程碑），都必须立即 commit 并推送至 `origin/main`，核实远端已包含最新提交。
- 前端开发（Web 工作台与微信小程序端）进入新阶段或重大页面改造前，须先产出可交互产品原型供用户审阅确认，确认后再开展 React / Uni-app 生产代码实现与联调（Phase 2 原型已定稿，Phase 3 若有大改请先确认原型）。
- 后端如需补充接口或并发加固，可继续与本地 Codex CLI 协作（遵循 `codex-workflow.md`：锁契约 → TDD 抓漏 → 全绿验收）。
- `D:\Univeristy` 原仓库仅作参考，不再往里提交新功能。
