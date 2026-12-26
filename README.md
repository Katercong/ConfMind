# ConfMind 智会通 · PTU 学术会议会务服务系统

面向高校学术会议场景的**「网页 + 微信小程序」双端会务服务系统**，用一套线上流程替代纸质表单与临时建群，打通**报名注册、议程发布、签到接待、资料分发与 AI 会务问答**全闭环。

> **模拟数据说明**：本仓库默认初始化的会议 `PTU-2026`（`2026 PTU 人工智能与软件工程学术研讨会`）及其参会者（林知远、苏清禾、周砚白等）、议程、资料与公告均为**虚构模拟数据**，仅用于功能演示与联调验收，不涉及任何真实个人信息。

---

## 核心功能规划

| 端侧 | 角色定位 | 当前状态 | 规划完整能力 |
| :--- | :--- | :--- | :--- |
| **Web 工作台**（`frontend/`） | 主办方 / 会务组 | v0.1 脚手架：会议总览 KPI、4 套主题切换、议程展示、快速签到核销、资料列表、离线 AI 问答 | Phase 2：会议/议程增删改、报名审核与 CSV 导出、扫码/输码核销台、资料与公告发布、主办方口令校验 |
| **微信小程序**（`miniprogram/`） | 参会者随身端 | v0.1 脚手架：4 标签导航（首页/议程/签到/资料与问答）、双主题样式、基础逻辑单测 | Phase 3：在线报名生成电子参会证二维码、议程筛选与收藏、一键签到、资料查阅下载、AI 会务问答 |
| **后端服务**（`confmind/`） | 统一 API 与数据层 | **Phase 1 已完成**：FastAPI + SQLite WAL 写事务、主办方轻量口令校验、会议/议程/资料/公告 CRUD、报名筛选与状态审计、防公式注入 CSV 导出、纯 Python 签到二维码 PNG、幂等扫码核销、离线来源卡片 + 可选 LLM 增强问答与多线程并发压测 | 接入真实线上模型与正式 RBAC/JWT 权限体系（演示后演进） |

## 目录结构

```text
ConfMind/
├─ confmind/                 # FastAPI 后端（api / db / schemas / cli）
├─ tests/                    # 后端 pytest 回归测试与 PTU 合规守卫
├─ frontend/                 # React 19 + Vite 6 + Tailwind v4 Web 工作台
├─ miniprogram/              # Uni-app Vue 3 微信小程序（兼容 H5 预览）
├─ docs/
│  ├─ competition-requirements.md  # 竞赛规则、选题锁定与提交清单
│  ├─ spec-v1.md                   # v1.0 数据表与 REST 接口契约
│  └─ HANDOFF-START.md             # 新对话续接开发交接蓝图
├─ pyproject.toml            # Python 依赖与 pytest / ruff 配置
├─ .env.example              # 环境变量模板
└─ AGENTS.md                 # 项目工程规范与合规红线
```

## 运行环境与依赖版本

- **Python**：`>= 3.11`（推荐配合 `uv` 管理虚拟环境）
  - `fastapi >= 0.115, < 1`、`uvicorn >= 0.30, < 1`、`pydantic >= 2.9, < 3`、`httpx >= 0.27, < 1`、`qrcode >= 7, < 9`
  - 开发与测试：`pytest >= 8, < 10`、`ruff >= 0.9, < 1`
- **Node.js**：`>= 18`（推荐 `>= 20`）
  - Web 端：`react ^19.1.0`、`vite ^6.3.2`、`tailwindcss ^4.1.4`、`typescript ^5.8.3`、`lucide-react ^0.511.0`、`qrcode ^1.5.4`
  - 小程序端：`@dcloudio/uni-app 3.0.0-5030920261208003`、`vue 3.4.21`、`wot-design-uni 1.14.0`、`tailwindcss 3.4.17`、`weapp-tailwindcss 3.7.0`、`vite 5.2.8`

## 快速启动步骤

### 1. 启动后端服务（默认端口 `8000`）

```bash
uv sync
uv run python -m confmind.cli
```

启动后自动初始化 `data/confmind.db`（SQLite WAL 模式）并幂等写入演示会议 `PTU-2026`。访问 `http://127.0.0.1:8000/api/v1/health` 可验证服务状态，`/docs` 可查看交互式接口文档。

主办方管理接口（创建会议、议程增删改、报名名单检索/导出与状态变更、发布资料与公告）受轻量口令保护，支持请求头 `X-Organizer-Token: <token>` 或 `Authorization: Bearer <token>`。可通过环境变量 `CONFMIND_ORGANIZER_TOKEN` 配置，留空时演示默认口令为 `ptu-demo-2026`。

### 2. 启动 Web 工作台（默认端口 `5173`）

```bash
cd frontend
npm install
npm run dev
```

打开浏览器访问 `http://127.0.0.1:5173`（已配置 `/api` 反向代理至 `http://127.0.0.1:8000`）。生产构建命令：`npm run build`（构建产物位于 `frontend/dist/`，后端重启后可自动托管）。

### 3. 启动微信小程序 / H5 预览

```bash
cd miniprogram
npm install
npm run dev:h5            # 浏览器 H5 预览（端口 5174）
npm run build:mp-weixin   # 构建微信小程序包至 dist/build/mp-weixin
```

使用微信开发者工具导入 `miniprogram/dist/build/mp-weixin` 即可运行模拟器与真机预览。真机环境可通过 `VITE_WECHAT_APPID` 配合 `npm run build:mp-weixin:env` 注入正式 AppID。

## 测试与代码检查

```bash
# 后端单元测试与静态检查（仓库根目录）
uv run pytest -q
uv run ruff check confmind tests

# Web 端类型检查与构建
cd frontend && npm run build

# 小程序纯逻辑单测与双目标构建
cd miniprogram && npm run test:logic && npm run build:h5 && npm run build:mp-weixin
```

## 文档索引

- [竞赛规则与交付需求](docs/competition-requirements.md)
- [v1.0 接口与数据模型契约](docs/spec-v1.md)
- [前端交互产品原型（Web 工作台 + 小程序预览）](docs/prototypes/frontend-prototype.html)
- [新对话启动交接蓝图](docs/HANDOFF-START.md)
