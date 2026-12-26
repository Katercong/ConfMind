"""Render 1920x1080 studio backdrops, header overlays, and intro/outro cards via Chrome CDP."""

from __future__ import annotations

from pathlib import Path

from scripts.cdp_client import ChromeCdpSession
from scripts.demo_video.script_data import (
    LAYOUT_GEOMETRY,
    SCENES,
    VIDEO_HEIGHT,
    VIDEO_WIDTH,
    SceneSpec,
)

_BASE_STYLE = f"""
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
html, body {{
  width: {VIDEO_WIDTH}px; height: {VIDEO_HEIGHT}px; overflow: hidden;
  font-family: "Microsoft YaHei", "PingFang SC", sans-serif;
  color: #1D2024;
}}
.bg {{
  position: relative; width: 100%; height: 100%;
  background:
    radial-gradient(circle at 12% 10%, rgba(169,50,38,0.08), transparent 40%),
    radial-gradient(circle at 88% 82%, rgba(36,95,83,0.09), transparent 46%),
    linear-gradient(155deg, #FAF6EE 0%, #F2EBDE 56%, #E8DFCE 100%);
}}
.grid {{
  position: absolute; inset: 0;
  background-image:
    linear-gradient(rgba(120,104,80,0.045) 1px, transparent 1px),
    linear-gradient(90deg, rgba(120,104,80,0.045) 1px, transparent 1px);
  background-size: 64px 64px;
}}
.web-frame {{
  position: absolute; border-radius: 18px; background: #FFFDF8;
  border: 2px solid rgba(110,94,72,0.22);
  box-shadow: 0 28px 72px rgba(45,36,24,0.16);
}}
.phone-shell {{
  position: absolute; border-radius: 38px; background: #1E1B18;
  border: 2px solid #3A342D;
  box-shadow: 0 28px 72px rgba(31,41,55,0.26);
}}
.sync-pill {{
  position: absolute; left: 1278px; top: 512px; width: 112px;
  padding: 10px 8px; border-radius: 14px; text-align: center;
  background: #FFFDF8; border: 1.5px solid rgba(169,50,38,0.42);
  color: #A93226; font-size: 13px; font-weight: 700; line-height: 1.35;
  box-shadow: 0 10px 24px rgba(169,50,38,0.14);
}}
"""


def _bg_web_html() -> str:
    g = LAYOUT_GEOMETRY["web"]
    return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"/><style>{_BASE_STYLE}</style></head>
<body><div class="bg"><div class="grid"></div>
<div class="web-frame" style="left:{g['web_x']-6}px;top:{g['web_y']-6}px;width:{g['web_w']+12}px;height:{g['web_h']+12}px;"></div>
</div></body></html>"""


def _bg_dual_html() -> str:
    g = LAYOUT_GEOMETRY["dual"]
    return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"/><style>{_BASE_STYLE}</style></head>
<body><div class="bg"><div class="grid"></div>
<div class="web-frame" style="left:{g['web_x']-6}px;top:{g['web_y']-6}px;width:{g['web_w']+12}px;height:{g['web_h']+12}px;"></div>
<div class="sync-pill">⇄<br/>双端实时<br/>状态同步</div>
<div class="phone-shell" style="left:{g['mob_x']-12}px;top:{g['mob_y']-12}px;width:{g['mob_w']+24}px;height:{g['mob_h']+24}px;"></div>
</div></body></html>"""


def _header_html(scene: SceneSpec) -> str:
    return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"/><style>
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
html, body {{ width: {VIDEO_WIDTH}px; height: {VIDEO_HEIGHT}px; background: transparent; font-family: "Microsoft YaHei", sans-serif; }}
.bar {{
  position: absolute; top: 34px; left: 110px; right: 110px;
  display: flex; align-items: center; justify-content: space-between;
}}
.left {{ display: flex; align-items: center; gap: 16px; }}
.tag {{
  background: #A93226; color: #FFF; font-size: 17px; font-weight: 700;
  padding: 7px 16px; border-radius: 999px; letter-spacing: 0.03em;
}}
.title {{ font-size: 27px; font-weight: 800; color: #1E293B; }}
.sub {{ font-size: 16px; color: #5C574F; font-weight: 600; }}
.sim {{
  background: rgba(36,95,83,0.12); color: #245F53; font-size: 14px; font-weight: 700;
  padding: 6px 14px; border-radius: 999px; border: 1px solid rgba(36,95,83,0.28);
}}
</style></head><body>
<div class="bar">
  <div class="left">
    <span class="tag">{scene.chapter_tag}</span>
    <div>
      <div class="title">{scene.title}</div>
      <div class="sub">{scene.subtitle}</div>
    </div>
  </div>
  <span class="sim">PTU-2026 · 虚构模拟数据演示</span>
</div>
</body></html>"""


def _intro_card_html(variant: str) -> str:
    if variant == "a":
        kicker = "「AI+校园服务」创新竞赛 · 选题 3"
        h1 = "ConfMind 智会通"
        h2 = "PTU 学术会议会务服务系统"
        pills = ["网页 + 微信小程序双端兼有", "SQLite WAL 并发幂等", "离线有据 AI 问答"]
    else:
        kicker = "一套线上双端流程 · 替代纸质表单与临时群聊"
        h1 = "从报名到核销的全链路闭环"
        h2 = "报名防 409 · 电子证二维码 · 议程冲突提醒 · 人工审批公告"
        pills = ["4 套 Web 书院皮肤", "宣纸 / 夜灯小程序双主题", "全部数据均为虚构模拟"]

    pills_html = "".join(f'<span class="pill">{p}</span>' for p in pills)
    return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"/><style>{_BASE_STYLE}
.center {{
  position: absolute; inset: 0; display: flex; flex-direction: column;
  align-items: center; justify-content: center; text-align: center; padding: 80px;
}}
.kicker {{
  font-size: 22px; font-weight: 700; color: #A93226; margin-bottom: 24px;
  padding: 8px 22px; border-radius: 999px; background: rgba(169,50,38,0.1);
  border: 1.5px solid rgba(169,50,38,0.28);
}}
h1 {{ font-size: 74px; font-weight: 900; color: #1E293B; letter-spacing: -0.02em; margin-bottom: 18px; }}
h2 {{ font-size: 32px; font-weight: 600; color: #245F53; margin-bottom: 40px; }}
.pills {{ display: flex; gap: 18px; flex-wrap: wrap; justify-content: center; }}
.pill {{
  background: #FFFDF8; color: #334155; font-size: 20px; font-weight: 700;
  padding: 12px 24px; border-radius: 14px; border: 1.5px solid #D8D1C4;
  box-shadow: 0 10px 26px rgba(45,36,24,0.08);
}}
</style></head><body><div class="bg"><div class="grid"></div>
<div class="center">
  <div class="kicker">{kicker}</div>
  <h1>{h1}</h1>
  <h2>{h2}</h2>
  <div class="pills">{pills_html}</div>
</div>
</div></body></html>"""


def _outro_card_html() -> str:
    return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"/><style>{_BASE_STYLE}
.center {{
  position: absolute; inset: 0; display: flex; flex-direction: column;
  align-items: center; justify-content: center; text-align: center; padding: 80px;
}}
h1 {{ font-size: 62px; font-weight: 900; color: #1E293B; margin-bottom: 16px; }}
h2 {{ font-size: 28px; color: #245F53; font-weight: 600; margin-bottom: 42px; }}
.cards {{ display: grid; grid-template-columns: repeat(3, 340px); gap: 26px; margin-bottom: 44px; }}
.card {{
  background: #FFFDF8; border: 2px solid #D8D1C4; border-radius: 20px; padding: 28px 22px;
  box-shadow: 0 14px 32px rgba(45,36,24,0.10);
}}
.num {{ font-size: 46px; font-weight: 900; color: #A93226; margin-bottom: 6px; }}
.lbl {{ font-size: 20px; font-weight: 700; color: #1E293B; }}
.sub {{ font-size: 15px; color: #64748B; margin-top: 6px; }}
.thanks {{ font-size: 24px; color: #475569; font-weight: 700; }}
</style></head><body><div class="bg"><div class="grid"></div>
<div class="center">
  <h1>ConfMind 智会通</h1>
  <h2>稳定 · 合规 · 可复现的 PTU 学术会议会务服务系统</h2>
  <div class="cards">
    <div class="card"><div class="num">32</div><div class="lbl">后端测试通过</div><div class="sub">并发幂等 · 口令 · CSV 防注入</div></div>
    <div class="card"><div class="num">27</div><div class="lbl">Web 端测试通过</div><div class="sub">真实浏览器全链路验收</div></div>
    <div class="card"><div class="num">12</div><div class="lbl">小程序端测试通过</div><div class="sub">H5 + 微信小程序双构建</div></div>
  </div>
  <div class="thanks">感谢各位评委老师审阅与指导</div>
</div>
</div></body></html>"""


def render_all_cards(build_dir: Path) -> list[Path]:
    """Render all backdrops, headers, and title/outro cards to build_dir/cards."""
    cards_dir = build_dir / "cards"
    cards_dir.mkdir(parents=True, exist_ok=True)
    outputs: list[Path] = []

    with ChromeCdpSession(width=VIDEO_WIDTH, height=VIDEO_HEIGHT) as cdp:
        jobs: list[tuple[str, str, bool]] = [
            ("bg_web_light.png", _bg_web_html(), False),
            ("bg_dual_light.png", _bg_dual_html(), False),
            ("card_01_intro_a.png", _intro_card_html("a"), False),
            ("card_01_intro_b.png", _intro_card_html("b"), False),
            ("card_06_outro.png", _outro_card_html(), False),
        ]
        for scene in SCENES:
            if scene.layout in ("web", "dual"):
                jobs.append((f"header_{scene.id}.png", _header_html(scene), True))

        for filename, html, transparent in jobs:
            out = cards_dir / filename
            cdp.render_html_to_png(
                html,
                out,
                width=VIDEO_WIDTH,
                height=VIDEO_HEIGHT,
                transparent=transparent,
                wait_ms=180,
            )
            outputs.append(out)
    return outputs
