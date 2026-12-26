# ConfMind 智会通 · PTU 学术会议会务服务系统

面向高校学术会议场景的**「网页 + 微信小程序」双端会务服务系统**，用一套线上流程替代纸质表单与临时建群，打通**报名注册、议程发布、签到接待、资料分发与 AI 会务问答**全闭环。

> **模拟数据与隐私隔离说明**：本仓库默认初始化的会议 `PTU-2026`（`2026 PTU 人工智能与软件工程学术研讨会`）及其参会者（林知远、苏清禾、周砚白等）、议程、资料与公告均为**虚构模拟数据**，仅用于功能演示与联调验收，不涉及任何真实个人信息。本地数据库 `data/` 与 `.env` 已配置在 `.gitignore` 中，严禁将真实身份信息、密钥或 API Key 提交至仓库。

---

## 核心功能与阶段进展

| 端侧 / 阶段 | 角色定位 | 当前状态 | 能力说明 / 后续规划 |
| :--- | :--- | :--- | :--- |
| **后端服务**（`confmind/`） | 统一 API 与数据层（FastAPI + SQLite WAL） | **Phase 1 已全部完成** | 8 张核心数据表、并发事务加固、主办方轻量口令保护、21 个 REST 接口、纯 Python 二维码 PNG、UTF-8 BOM 防公式注入 CSV 导出、离线有据与可选云端脱敏增强 AI 问答（`pytest` 32 项通过） |
| **Web 主办方工作台**（`frontend/`） | 主办方 / 会务组（React 19 + Vite 6 + Tailwind v4） | **Phase 2 已全部完成并浏览器验收** | ① 4 套皮肤（闽派书院 / 晴空玻璃 / 暖阳手账 / 书院夜灯）+ Lucian 触感壳层、居中顶部横向 FLIP 弹簧导航、会议切换与新建、口令解锁会话、堆叠弹簧 Toast；<br>② 总览看板（紫霄日/夜插画、演示二维码、4 KPI、SVG 签到率环形图、身份分布条）与 4 大居中放大悬浮交互看板（议程编排 CRUD、报名审核与 CSV 导出及真实二维码电子票据、现场核销签到台含朱砂落印动画与 Web Audio 提示音、资料分发与公告发布）；<br>③ 智会 Muse AI 侧栏（文档精读模式、宽窄切换、上下文检索范围胶囊、2×2 Spaces、冲突巡检、来源跳转、公告草稿经主办方口令审批直连发布）与底部毛玻璃 `Ctrl+K` 快捷命令胶囊（`test:logic` 27 项通过，真实浏览器 E2E 与 6 项视觉修复复测全绿） |
| **微信小程序**（`miniprogram/`） | 参会者随身端（Uni-app Vue 3） | **Phase 3 已完成（H5 实测通过）** | 4 个完整标签页（会议首页在线报名防 `409`、大会议程搜索/筛选/收藏与时间重叠冲突提醒、参会签到纯 JS `canvas` 真可扫二维码电子证与朱砂落印同步、资料分类查阅原子计次与 AI 离线有据问答+依据卡）；宣纸/夜灯双主题（含底栏图标联动与零闪烁切换）、脱敏参会名录（不含 `contact` PII）、`test:logic` 12 项与双端构建全绿（微信开发者工具真机预览待导入实测） |
| **竞赛交付打包** | 演示与材料归档 | **Phase 4（规划中）** | 演示视频录制、说明文档生成、Cloudflare Tunnel 演示脚本、干净源码包与报名表 |

## 目录结构

```text
ConfMind/
├─ confmind/                 # FastAPI 后端（api / db / schemas / qr / ai / cli）
├─ tests/                    # 后端 pytest 回归测试与 PTU 合规守卫
├─ frontend/                 # React 19 + Vite 6 + Tailwind v4 Web 主办方工作台
│  ├─ src/
│  │  ├─ api/                # 后端 REST 客户端封装
│  │  ├─ components/         # 工作台面板、悬浮看板、Muse AI 侧栏与 Ctrl+K 胶囊
│  │  └─ utils/              # 数据格式化、提示音与交互辅助工具
│  └─ tests/
│     └─ logic.test.mjs      # Web 端纯逻辑单元测试
├─ miniprogram/              # Uni-app Vue 3 微信小程序（兼容 H5 预览）
├─ docs/
│  ├─ prototypes/
│  │  └─ frontend-prototype.html  # 可交互产品原型（Web 工作台 + 小程序预览）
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

# Web 端逻辑单测、类型检查与构建（仓库根目录）
npm --prefix frontend run test:logic
npm --prefix frontend run build

# 小程序纯逻辑单测与双目标构建（仓库根目录）
npm --prefix miniprogram run test:logic
npm --prefix miniprogram run build:h5
npm --prefix miniprogram run build:mp-weixin
```

## 文档索引

- [竞赛规则与交付需求](docs/competition-requirements.md)
- [v1.0 接口与数据模型契约](docs/spec-v1.md)
- [前端交互产品原型（Web 工作台 + 小程序预览）](docs/prototypes/frontend-prototype.html)
- [新对话启动交接蓝图](docs/HANDOFF-START.md)
