"""Storyboard, narration script, layout geometry, and compliance checks for ConfMind demo video."""

from __future__ import annotations

from dataclasses import dataclass

VIDEO_WIDTH = 1920
VIDEO_HEIGHT = 1080
VIDEO_FPS = 30
MAX_DURATION_SEC = 295.0
DEFAULT_TTS_VOICE = "zh-CN-YunxiNeural"
DEFAULT_TTS_RATE = "+2%"

BANNED_SCHOOL_NAME = "\u8386\u7530\u5b66\u9662"
LEGACY_BRAND = "Campus" + "Mind"

LAYOUT_GEOMETRY: dict[str, dict[str, int]] = {
    "web": {"web_x": 249, "web_y": 140, "web_w": 1422, "web_h": 800},
    "mobile": {"mob_x": 1270, "mob_y": 140, "mob_w": 390, "mob_h": 780},
    "dual": {
        "web_x": 110,
        "web_y": 148,
        "web_w": 1140,
        "web_h": 768,
        "mob_x": 1420,
        "mob_y": 148,
        "mob_w": 360,
        "mob_h": 768,
    },
}


@dataclass(frozen=True)
class Beat:
    text: str
    pause_after: float = 0.28
    step_title: str = ""
    step_desc: str = ""


@dataclass(frozen=True)
class SceneSpec:
    id: str
    layout: str  # "card" | "web" | "mobile" | "dual"
    chapter_tag: str
    title: str
    subtitle: str
    beats: tuple[Beat, ...]


SCENES: tuple[SceneSpec, ...] = (
    SceneSpec(
        id="01_intro",
        layout="card",
        chapter_tag="开篇导览",
        title="ConfMind 智会通",
        subtitle="PTU 学术会议会务服务系统 · 网页与微信小程序双端协同",
        beats=(
            Beat(
                "各位评委老师好！这是 ConfMind 智会通，面向高校学术会议的网页与小程序双端会务系统。",
                pause_after=0.30,
            ),
            Beat(
                "它用一套线上流程替代纸质表单和临时群聊，打通筹备、签到与答疑。视频内均为虚构模拟数据。",
                pause_after=0.40,
            ),
        ),
    ),
    SceneSpec(
        id="02_web_overview",
        layout="web",
        chapter_tag="01 · 主办方工作台总览",
        title="会议态势一目了然，四套书院皮肤自由切换",
        subtitle="隐藏个人隐私 · 实时签到进度 · 弹窗查看与独立分栏一键切换",
        beats=(
            Beat(
                "首先进入 Web 主办方工作台。总览首页一眼看清会议详情、报名进度与实时签到率，且默认隐藏个人联系方式。",
                pause_after=0.30,
            ),
            Beat(
                "右上角内置闽派书院、书院夜灯、晴空玻璃、暖阳手账四套皮肤，切夜灯时插画同步变夜景，适配不同会场大屏。",
                pause_after=0.30,
            ),
            Beat(
                "点开近期议程可在居中弹窗里快速查看，需要专注编辑时，点右上角即可一键展开为独立分栏。",
                pause_after=0.35,
            ),
        ),
    ),
    SceneSpec(
        id="03_web_manage",
        layout="web",
        chapter_tag="02 · 会前筹备与后台管理",
        title="口令隐私保护、名单导出、议程编排与课件计次",
        subtitle="未解锁隐藏联系方式 · 表格安全导出 · 新增重叠议程 · 查阅次数实时加一",
        beats=(
            Beat(
                "来到报名名单页，未解锁口令前会自动隐去联系方式；输入主办方口令解锁后，才展示完整明细。",
                pause_after=0.30,
            ),
            Beat(
                "会务组可按姓名快速筛选参会者，并一键导出规范的报名表格，用 Excel 打开不乱码、更安全。",
                pause_after=0.30,
            ),
            Beat(
                "切到议程编排，既能按专题搜索，也能随时新增场次。这里新加一场下午两点半的分论坛，删改议程也不会误删关联课件。",
                pause_after=0.30,
            ),
            Beat(
                "在资料与公告中心发布课件后，每次点击查阅，下载次数都会实时准确加一。",
                pause_after=0.35,
            ),
        ),
    ),
    SceneSpec(
        id="04_mp_register",
        layout="mobile",
        chapter_tag="03 · 参会者小程序随身端",
        title="在线报名防重、电子参会证与深色夜灯护眼",
        subtitle="填写信息一键报名 · 自动生成可扫二维码 · 暗光会场同样清晰",
        beats=(
            Beat(
                "再看参会者微信小程序。在首页填写信息就能在线报名；同一人重复提交时系统会友好拦截，避免重复记录。",
                pause_after=0.30,
                step_title="填写信息，自动防重复报名",
                step_desc="填写姓名单位即可提交，同一联系方式重复提交会自动拦截提醒",
            ),
            Beat(
                "前往电子参会证，手机本地立刻生成专属签到码和高清二维码，弱网会场也能顺畅亮码。",
                pause_after=0.30,
                step_title="即刻亮出电子参会证",
                step_desc="手机本地生成专属签到码与高清二维码，到场直接亮码核销",
            ),
            Beat(
                "点右上角可在宣纸与夜灯主题间秒切，深色模式下二维码依旧保留清晰白底，暗光环境同样好扫。",
                pause_after=0.35,
                step_title="宣纸与夜灯双主题秒切",
                step_desc="切换深色夜灯模式，二维码依旧保留清晰白底，暗光报告厅也能秒扫",
            ),
        ),
    ),
    SceneSpec(
        id="05_dual_checkin",
        layout="dual",
        chapter_tag="04 · 双端实时核销联动",
        title="主办方扫码核销、朱砂落印与双端实时同步",
        subtitle="摄像头与图片直扫二维码 · 小程序原生扫一扫 · 连点不重算",
        beats=(
            Beat(
                "来到现场核销。主办方既能用小程序原生扫一扫，也能在左侧网页打开摄像头或直接识别参会证二维码一秒核销，连点两次也绝不算重。",
                pause_after=0.30,
            ),
            Beat(
                "票据立刻盖上朱砂印章，同时右侧小程序刷新同步落印已核销，左侧切回总览看板，签到人数与进度环也实时上涨。",
                pause_after=0.35,
            ),
        ),
    ),
    SceneSpec(
        id="06_web_muse_and_search",
        layout="web",
        chapter_tag="05 · 快捷搜索与智会 Muse",
        title="底部快捷搜索直达，AI 有据回答附带出处",
        subtitle="关键词直达页面 · 真实会务数据作答 · 来源卡片一键核对",
        beats=(
            Beat(
                "想快速定位议程或参会人，点开底部快捷搜索栏，输关键词即可直达目标页面。",
                pause_after=0.30,
            ),
            Beat(
                "打开右上角智会 Muse 助手，一键生成签到态势速报，每条回答都基于真实会务数据并附带出处卡片。",
                pause_after=0.30,
            ),
        ),
    ),
    SceneSpec(
        id="07_dual_muse_announce",
        layout="dual",
        chapter_tag="05 · 人工审批公告双端同步",
        title="AI 草拟通知、主办方把关批准，小程序即时送达",
        subtitle="绝不越权自动发送 · 人工核对一键发布 · 参会端实时刷新收到",
        beats=(
            Beat(
                "让 Muse 草拟通知后，系统绝不越权乱发，必须由主办方人工核对并点击批准发布，右侧小程序才会即时同步收到新公告。",
                pause_after=0.35,
            ),
        ),
    ),
    SceneSpec(
        id="08_mp_conflict_and_ai",
        layout="mobile",
        chapter_tag="05 · 参会端冲突提醒与答疑",
        title="收藏议程自动发现撞车，随身 AI 随时查指引",
        subtitle="两场议程时间重叠即刻提醒 · 快捷提问查会场路线与课件资料",
        beats=(
            Beat(
                "回到小程序议程页，同时收藏下午两点和刚才新增的两点半分论坛，顶部立刻弹出时间冲突提醒，避免跑错会场。",
                pause_after=0.30,
                step_title="收藏议程，时间撞车秒提醒",
                step_desc="同时收藏下午两点与刚新增的两点半分论坛，顶部立刻弹出冲突提醒",
            ),
            Beat(
                "切到资料与问答页，既能查阅课件，也能点快捷问题咨询签到路线，就算离线也能给出有据答复。",
                pause_after=0.35,
                step_title="随身 AI 问答与课件查阅",
                step_desc="点一下快捷问题即可查签到路线与日程，附带清晰出处，离线也能答",
            ),
        ),
    ),
    SceneSpec(
        id="09_outro",
        layout="card",
        chapter_tag="总结与致谢",
        title="贴合校园办会需求，稳定可复现的双端方案",
        subtitle="网页主办方工作台 · 微信小程序参会端 · 84 项自动化验证全部通过",
        beats=(
            Beat(
                "以上就是智会通完整演示。系统已通过八十四项自动化测试与微信真机实测，稳定流畅、开箱即用。",
                pause_after=0.35,
            ),
            Beat(
                "感谢各位评委老师的审阅与指导！",
                pause_after=0.65,
            ),
        ),
    ),
)


def prepare_tts_text(text: str) -> str:
    """Normalize punctuation lightly for clearer Chinese speech synthesis."""
    return text.replace("PTU", "P T U")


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
        if scene.layout not in ("card", "web", "mobile", "dual"):
            errors.append(f"Unsupported layout '{scene.layout}' in {scene.id}")
        joined = " ".join(
            [
                scene.chapter_tag,
                scene.title,
                scene.subtitle,
                *(b.text for b in scene.beats),
                *(b.step_title for b in scene.beats),
                *(b.step_desc for b in scene.beats),
            ]
        )
        if BANNED_SCHOOL_NAME in joined:
            errors.append(f"Banned school name detected in scene {scene.id}")
        if LEGACY_BRAND.lower() in joined.lower():
            errors.append(f"Legacy brand detected in scene {scene.id}")
    return errors
