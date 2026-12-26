# ConfMind 智会通 · PTU 学术会议会务服务系统

面向高校学术会议场景的**「网页 + 微信小程序」双端会务服务系统**，用一套线上流程替代纸质表单与临时建群，打通**报名注册、议程编排、双端真扫码核销、资料分发、公告审批与 AI 有据问答**全闭环。

> **模拟数据与隐私隔离说明**：本仓库默认初始化的演示会议 `PTU-2026`（`2026 PTU 人工智能与软件工程学术研讨会`）及其参会者、议程、资料与公告均为**虚构模拟数据**，仅用于功能演示与联调验收，不涉及任何真实个人信息。本地数据库 `data/`、环境变量 `.env` 与生成物目录 `outputs/`、`work/` 均已加入 `.gitignore`，严禁将真实身份信息、密钥或 API Key 提交至仓库。

---

## 核心功能总览

| 模块 | 角色定位 | 核心能力 |
| :--- | :--- | :--- |
| **Web 主办方工作台**（`frontend/`） | 主办方 / 会务组 | 64px 单行极简粘性顶栏（会议切换与新建、居中 FLIP 弹簧导航、2×2 视觉主题色板、主办方口令解锁会话、刷新与智会 Muse 入口），支持 4 套书院皮肤（闽派书院 / 晴空玻璃 / 暖阳手账 / 书院夜灯）；非对称双栏 Bento 总览（紫霄日/夜插画、演示二维码、实时签到率环与隐私脱敏统计）；居中放大悬浮看板与独立分栏无缝切换，涵盖议程 CRUD、报名审核与安全 CSV 导出、电子票据、**摄像头实时扫码（`BarcodeDetector` + `jsQR`）/ 识别二维码图片 / USB 扫码枪连扫**核销台（朱砂落印与提示音）、资料发布与公告管理；内置 **智会 Muse AI 侧栏**（态势速报、冲突巡检、出处跳转、公告草稿经主办方人工批准后直连发布）与底部 `Ctrl+K` 快捷搜索胶囊 |
| **微信小程序端**（`miniprogram/`） | 参会者 / 现场工作人员 | 4 个完整页面（会议首页、大会议程、参会签到、资料与问答）：支持在线报名与重复拦截、议程关键词/专题筛选与收藏时间冲突提醒、本地 `canvas` 高清电子参会证二维码与朱砂落印同步、**工作人员原生 `uni.scanCode` 扫一扫核销（支持连续扫码与 H5 网页降级提示）**、课件分类查阅与下载计次、离线有据 AI 会务问答与参考依据卡；内置宣纸/夜灯双主题（底栏图标联动且深色模式保留二维码白底） |
| **后端 API 与数据层**（`confmind/`） | 统一服务与安全隔离 | 21 个 REST 接口与 8 张 SQLite（WAL）核心表；`BEGIN IMMEDIATE` 写事务防并发冲突、重复报名与重复核销防重算、取消与核销互斥、关联资料 `ON DELETE SET NULL`、下载计数原子自增；受保护管理接口采用 `X-Organizer-Token` / `Authorization: Bearer` 常量时间口令校验；公开总览与核销接口通过 `PublicRegistrationOut` 彻底剥离 `contact` PII；纯 Python 输出灰度二维码 PNG 与 UTF-8 BOM 防公式注入 CSV；AI 问答默认离线有据检索，可选接入 OpenAI 兼容大模型并在请求/回答/来源卡片/日志全链路脱敏隐藏联系方式 |
| **部署与交付工具链**（`scripts/`） | 现场演示与合规归档 | 一键答辩现场公网 HTTPS 演示（单端口托管 + 可选 Cloudflare Tunnel）、干净源码打包与隐私/`PTU` 校名/密钥自动审计、带真实双端无头截图的参数化 DOCX/PDF 作品说明文档生成、1080p 演示视频全自动制作流水线（`edge-tts` 配音、算法合成背景音乐、真实双浏览器同步录屏、硬字幕与质检图） |

## 技术栈总览

> 本系统采用 **FastAPI + SQLite（WAL）** 统一后端，搭配 **React 19 + Vite 6 + Tailwind v4（TypeScript）** 主办方网页工作台与 **Uni-app Vue 3** 微信小程序端，集成 **qrcode / jsQR / `uni.scanCode`** 双端二维码生成与真扫码核销，以及离线有据检索与可选大模型脱敏增强的 AI 会务问答。

### 运行环境与主要依赖

- **Python**：`>= 3.11`（推荐 `uv` 管理虚拟环境）
  - 运行依赖：`fastapi >= 0.115, < 1`、`uvicorn >= 0.30, < 1`、`pydantic >= 2.9, < 3`、`httpx >= 0.27, < 1`、`qrcode >= 7, < 9`
  - 开发与测试：`pytest >= 8, < 10`、`ruff >= 0.9, < 1`
- **Node.js**：`>= 18`（推荐 `>= 20`）
  - Web 工作台：`react ^19.1.0`、`vite ^6.3.2`、`tailwindcss ^4.1.4`、`typescript ^5.8.3`、`lucide-react ^0.511.0`、`qrcode ^1.5.4`、`jsqr ^1.4.0`
  - 小程序端：`@dcloudio/uni-app 3.0.0-5030920261208003`、`vue 3.4.21`、`wot-design-uni 1.14.0`、`tailwindcss 3.4.17`、`weapp-tailwindcss 3.7.0`、`vite 5.2.8`

## 目录结构

```text
ConfMind/
├─ confmind/                 # FastAPI 后端（api / db / schemas / qr / ai / cli）
├─ tests/                    # 后端 pytest 回归测试、并发测试与 PTU 合规守卫
├─ frontend/                 # React 19 + Vite 6 + Tailwind v4 Web 主办方工作台
│  ├─ src/
│  │  ├─ api/                # 后端 REST 客户端与会话口令封装
│  │  ├─ components/         # 工作台面板、悬浮看板、核销扫码台、Muse 侧栏与快捷搜索胶囊
│  │  └─ utils/              # 数据格式化、二维码解码（qrScanner.ts）、提示音与 Muse 工具
│  └─ tests/
│     ├─ logic.test.mjs      # Web 端纯逻辑与扫码工具单元测试
│     └─ panels.test.mjs     # Web 端核心组件状态、权限与契约单元测试
├─ miniprogram/              # Uni-app Vue 3 微信小程序（兼容 H5 预览）
│  ├─ src/                   # 页面（首页/议程/签到/资料）、双主题、状态仓与纯 JS 逻辑
│  └─ tests/                 # 小程序纯逻辑、扫一扫核销与静态合规单元测试
├─ scripts/                  # 现场演示、源码审计打包、文档与视频生成脚本
│  ├─ cdp_client.py          # 纯标准库 Chrome/Edge CDP 截图、录帧与隔离服务工具
│  ├─ public_demo.py         # 答辩现场单端口托管与 Cloudflare Tunnel 封装
│  ├─ start_public_demo.ps1  # Windows 一键启动答辩公网演示脚本
│  ├─ package_source.py      # 干净源码打包器与校名/密钥/隐私自动审计
│  ├─ build_submission_doc.py # 参数化 DOCX + LibreOffice PDF 作品说明文档生成器
│  └─ demo_video/            # ≤5 分钟 1080p 双端演示视频自动生成流水线
├─ docs/
│  ├─ prototypes/
│  │  └─ frontend-prototype.html  # 可交互产品原型（Web 工作台 + 小程序预览）
│  ├─ competition-requirements.md  # 竞赛规则、选题锁定与提交清单
│  └─ spec-v1.md                   # v1.0 数据表与 REST 接口契约
├─ pyproject.toml            # Python 依赖与 pytest / ruff 配置
├─ .env.example              # 环境变量模板
└─ AGENTS.md                 # 项目工程规范与合规红线
```

## 快速启动与部署步骤

### 1. 启动后端服务（默认端口 `8000`）

```bash
uv sync
uv run python -m confmind.cli
```

启动后自动初始化 `data/confmind.db`（SQLite WAL 模式）并写入演示会议 `PTU-2026`。访问 `http://127.0.0.1:8000/api/v1/health` 可验证健康状态，`/docs` 可查看交互式接口文档。

主办方管理接口（创建会议、议程增删改、报名名单检索/导出与状态变更、发布资料与公告）受轻量口令保护，支持请求头 `X-Organizer-Token: <token>` 或 `Authorization: Bearer <token>`。可通过环境变量 `CONFMIND_ORGANIZER_TOKEN` 配置，留空时默认演示口令为 `ptu-demo-2026`。如需开启云端大模型增强，可在 `.env` 中配置 `CONFMIND_LLM_API_KEY`（未配置或异常时自动回退至离线有据模式）。

### 2. 启动 Web 主办方工作台（默认端口 `5173`）

```bash
cd frontend
npm install
npm run dev
```

打开浏览器访问 `http://127.0.0.1:5173`（已配置 `/api` 代理至 `http://127.0.0.1:8000`）。生产构建：`npm run build`（输出至 `frontend/dist/`，后端重启后自动托管）。

### 3. 启动微信小程序 / H5 预览

```bash
cd miniprogram
npm install
npm run dev:h5            # 浏览器 H5 预览（端口 5174）
npm run build:mp-weixin   # 构建微信小程序包至 dist/build/mp-weixin
```

使用微信开发者工具导入 `miniprogram/dist/build/mp-weixin` 即可运行模拟器与真机预览。真机环境可通过 `VITE_WECHAT_APPID` 配合 `npm run build:mp-weixin:env` 注入正式 AppID。

### 4. 一键演示部署与材料打包

所有生成物默认写入 `outputs/`，中间缓存写入 `work/`，均已被 `.gitignore` 排除。

```powershell
# 答辩现场公网演示（预检 / 启动服务与可选 Cloudflare Tunnel）
uv run python -m scripts.public_demo --check-only
powershell -ExecutionPolicy Bypass -File .\scripts\start_public_demo.ps1

# 生成并审计干净源码压缩包（自动剔除 data/、.env、node_modules/、.venv/、outputs/、work/）
uv run python -m scripts.package_source --class-name 班级 --leader-name 队长姓名 --project-name 智会通ConfMind

# 实时截取 Web + 小程序双端界面并生成 DOCX + PDF 作品说明文档（需 Chrome/Edge 与 LibreOffice）
uv run python -m scripts.build_submission_doc --class-name 班级 --leader-name 队长姓名 --project-name 智会通ConfMind

# 全自动生成 ≤5 分钟 1080p 演示视频、SRT 字幕与质检接触表（需 Chrome/Edge 与 FFmpeg）
uv run python -m scripts.demo_video.run_all
```

## 测试与质量验证

仓库内置 **175 项自动化测试**（后端 `pytest` **72 项** + Web 端 `test:logic` **74 项** + 小程序端 `test:logic` **29 项**），覆盖并发事务与防重算、口令权限与运行期 `401` 恢复、公开接口与 AI 全链路脱敏、切会异步隔离、双端真扫码解码与 `PTU` 校名合规守卫。

```bash
# 后端单元测试与静态检查（仓库根目录）
uv run pytest -q
uv run ruff check confmind tests scripts

# Web 端逻辑/组件测试与生产构建（仓库根目录）
npm --prefix frontend run test:logic
npm --prefix frontend run build

# 小程序端逻辑测试与双目标构建（仓库根目录）
npm --prefix miniprogram run test:logic
npm --prefix miniprogram run build:h5
npm --prefix miniprogram run build:mp-weixin
```

## 文档索引

- [竞赛规则与交付需求](docs/competition-requirements.md)
- [v1.0 接口与数据模型契约](docs/spec-v1.md)
- [前端交互产品原型（Web 工作台 + 小程序预览）](docs/prototypes/frontend-prototype.html)
