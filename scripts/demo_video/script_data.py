"""Storyboard, narration script, layout geometry, and compliance checks for ConfMind demo video."""

from __future__ import annotations

from dataclasses import dataclass

VIDEO_WIDTH = 1920
VIDEO_HEIGHT = 1080
VIDEO_FPS = 30
MAX_DURATION_SEC = 295.0
DEFAULT_TTS_VOICE = "zh-CN-YunxiNeural"
DEFAULT_TTS_RATE = "+8%"

BANNED_SCHOOL_NAME = "\u8386\u7530\u5b66\u9662"
LEGACY_BRAND = "Campus" + "Mind"

LAYOUT_GEOMETRY: dict[str, dict[str, int]] = {
    "web": {"web_x": 210, "web_y": 146, "web_w": 1500, "web_h": 844},
    "dual": {
        "web_x": 110,
        "web_y": 168,
        "web_w": 1140,
        "web_h": 768,
        "mob_x": 1420,
        "mob_y": 168,
        "mob_w": 360,
        "mob_h": 768,
    },
}


@dataclass(frozen=True)
class Beat:
    text: str
    pause_after: float = 0.28


@dataclass(frozen=True)
class SceneSpec:
    id: str
    layout: str  # "card" | "web" | "dual"
    chapter_tag: str
    title: str
    subtitle: str
    beats: tuple[Beat, ...]


SCENES: tuple[SceneSpec, ...] = (
    SceneSpec(
        id="01_intro",
        layout="card",
        chapter_tag="开篇总览",
        title="ConfMind 智会通",
        subtitle="PTU 学术会议会务服务系统 · 网页与微信小程序双端联动",
        beats=(
            Beat(
                "各位评委老师好！这是 ConfMind 智会通，面向高校学术会议场景的网页与微信小程序双端会务服务系统。",
                pause_after=0.35,
            ),
            Beat(
                "它用一套线上流程替代纸质表单与临时群聊，打通报名注册、议程编排、幂等签到、资料分发与有据 AI 问答全闭环。本视频全部数据均为虚构模拟数据。",
                pause_after=0.45,
            ),
        ),
    ),
    SceneSpec(
        id="02_web_overview",
        layout="web",
        chapter_tag="01 · Web 主办方工作台",
        title="总览看板、四套皮肤与居中缩放交互看板",
        subtitle="零隐私泄露总览 · 实时签到率圆环 · 弹窗与独立分栏一键切换",
        beats=(
            Beat(
                "首先进入 Web 主办方工作台。总览看板聚合会议信息、演示二维码、实时报名与签到统计以及身份分布条，且不展示任何参会者联系方式。",
                pause_after=0.30,
            ),
            Beat(
                "界面提供闽派书院、晴空玻璃、暖阳手账和书院夜灯四套主题皮肤，切换夜灯时顶栏插画同步联动，满足不同光线下的会场大屏展示。",
                pause_after=0.30,
            ),
            Beat(
                "点击任意指标卡片即可居中放大弹出交互看板，处理完议程或报名后，背后总览指标实时刷新，也可以一键展开为独立分栏。",
                pause_after=0.35,
            ),
        ),
    ),
    SceneSpec(
        id="03_dual_checkin",
        layout="dual",
        chapter_tag="02 · 双端实时联动",
        title="小程序在线报名、Canvas 二维码与朱砂落印核销",
        subtitle="防 409 重复报名 · 严格幂等签到 · 参会端状态实时同步",
        beats=(
            Beat(
                "在右侧微信小程序随身端，参会者填写虚构信息提交报名，系统基于会议码与联系方式唯一约束防重复，并立即生成专属签到码。",
                pause_after=0.30,
            ),
            Beat(
                "切换至电子参会证，页面使用纯 JS 在本地画布绘制真可扫二维码，即使在深色夜灯主题下也保留白底静区，弱网会场同样清晰可扫。",
                pause_after=0.30,
            ),
            Beat(
                "主办方在 Web 端输入口令解锁管理权限后，即可在核销签到台输入签到码或扫描二维码载荷完成核销，并发点击也严格只计数一次。",
                pause_after=0.30,
            ),
            Beat(
                "核销完成后电子票据立即盖上朱砂已核销印章，右侧小程序同步刷新状态，背后总览签到率同步上升。",
                pause_after=0.40,
            ),
        ),
    ),
    SceneSpec(
        id="04_web_manage",
        layout="web",
        chapter_tag="03 · 会务管理闭环",
        title="议程排期、防注入 CSV 导出与资料原子计次",
        subtitle="主办方口令隔离 · 审计日志留痕 · UTF-8 BOM 安全导出",
        beats=(
            Beat(
                "在议程管理模块，会务组可按专题和关键词筛选，并新增、编辑或删除报告，删除议程时会自动保留关联资料并置空外键。",
                pause_after=0.30,
            ),
            Beat(
                "报名审核列表受主办方口令保护，支持状态变更审计流水与已签到锁定，并可一键导出带防公式注入保护的 CSV 名单。",
                pause_after=0.30,
            ),
            Beat(
                "在资料与公告中心发布课件或重要通知后，参会者每一次查阅都会通过数据库原子操作累计下载次数。",
                pause_after=0.35,
            ),
        ),
    ),
    SceneSpec(
        id="05_muse_and_mp",
        layout="dual",
        chapter_tag="04 · AI 会务助手与冲突提醒",
        title="智会 Muse 人工审批公告、Ctrl+K 与议程冲突巡检",
        subtitle="离线有据问答 · 依据卡可追溯 · 隐私字段全链路过滤",
        beats=(
            Beat(
                "点击打开智会 Muse AI 侧栏，它基于当前会议实时统计、议程、资料与公告给出有据回答，并附上可点击跳转的来源卡片。",
                pause_after=0.30,
            ),
            Beat(
                "让 Muse 草拟会务公告后，必须经主办方人工核对并点击批准发布，才会正式写入公告列表并同步到小程序首页，同时支持底部 Ctrl+K 快捷检索。",
                pause_after=0.30,
            ),
            Beat(
                "在小程序端，参会者还可以收藏感兴趣的议程，当所选场次时间重叠时系统会自动弹出醒目冲突提醒，并随时通过快捷问答查询会务指引。",
                pause_after=0.40,
            ),
        ),
    ),
    SceneSpec(
        id="06_outro",
        layout="card",
        chapter_tag="总结与致谢",
        title="稳定、合规、可复现的双端会务方案",
        subtitle="后端 32 项 · Web 27 项 · 小程序 12 项自动化测试全部通过",
        beats=(
            Beat(
                "ConfMind 智会通已完成后端并发幂等加固、Web 主办方工作台与微信小程序参会端全链路验证，并提供一键源码合规审计与公网演示脚本。",
                pause_after=0.35,
            ),
            Beat(
                "感谢各位评委老师审阅与指导！",
                pause_after=0.60,
            ),
        ),
    ),
)


def prepare_tts_text(text: str) -> str:
    """Normalize punctuation lightly for clearer Chinese speech synthesis."""
    return text.replace("Ctrl+K", "Control K").replace("HTTP 409", "409").replace("PTU", "P T U")


def validate_storyboard() -> list[str]:
    """Validate storyboard structure and compliance rules."""
    errors: list[str] = []
    seen_ids: set[str] = set()
    for scene in SCENES:
        if scene.id in seen_ids:
            errors.append(f"Duplicate scene id: {scene.id}")
        seen_ids.add(scene.id)
        if not scene.beats:
            errors.append(f"Scene has no beats: {scene.id}")
        if scene.layout not in ("card", "web", "dual"):
            errors.append(f"Unsupported layout '{scene.layout}' in {scene.id}")
        joined = " ".join([scene.chapter_tag, scene.title, scene.subtitle, *(b.text for b in scene.beats)])
        if BANNED_SCHOOL_NAME in joined:
            errors.append(f"Banned school name detected in scene {scene.id}")
        if LEGACY_BRAND.lower() in joined.lower():
            errors.append(f"Legacy brand detected in scene {scene.id}")
    return errors
