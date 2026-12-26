"""Render 1920x1080 studio backdrops, header overlays, mobile step guides, and intro/outro cards."""

from __future__ import annotations

import html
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
.phone-shell-lg {{
  position: absolute; border-radius: 44px; background: #1E1B18;
  border: 3px solid #3A342D;
  box-shadow: 0 32px 76px rgba(31,41,55,0.28);
}}
.phone-notch {{
  position: absolute; left: 50%; top: 8px; width: 108px; height: 10px;
  margin-left: -54px; border-radius: 999px; background: #3A342D; opacity: 0.72;
}}
.sync-pill {{
  position: absolute; left: 1278px; top: 492px; width: 112px;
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


def _bg_mobile_html() -> str:
    g = LAYOUT_GEOMETRY["mobile"]
    return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"/><style>{_BASE_STYLE}</style></head>
<body><div class="bg"><div class="grid"></div>
<div class="phone-shell-lg" style="left:{g['mob_x']-14}px;top:{g['mob_y']-14}px;width:{g['mob_w']+28}px;height:{g['mob_h']+28}px;">
  <div class="phone-notch"></div>
</div>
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
  padding: 7px 16px; border-radius: 999px; letter-spacing: 0.03em; white-space: nowrap;
}}
.title {{ font-size: 27px; font-weight: 800; color: #1E293B; }}
.sub {{ font-size: 16px; color: #5C574F; font-weight: 600; }}
.sim {{
  background: rgba(36,95,83,0.12); color: #245F53; font-size: 14px; font-weight: 700;
  padding: 6px 14px; border-radius: 999px; border: 1px solid rgba(36,95,83,0.28); white-space: nowrap;
}}
</style></head><body>
<div class="bar">
  <div class="left">
    <span class="tag">{html.escape(scene.chapter_tag)}</span>
    <div>
      <div class="title">{html.escape(scene.title)}</div>
      <div class="sub">{html.escape(scene.subtitle)}</div>
    </div>
  </div>
  <span class="sim">PTU-2026 · 虚构模拟数据演示</span>
</div>
</body></html>"""


def _mobile_steps_html(scene: SceneSpec, active_idx: int) -> str:
    items_html: list[str] = []
    for idx, beat in enumerate(scene.beats):
        is_active = idx == active_idx
        is_done = idx < active_idx
        card_cls = "step active" if is_active else ("step done" if is_done else "step")
        badge = "正在演示" if is_active else ("已完成" if is_done else "下一步")
        step_title = html.escape(beat.step_title or f"步骤 {idx + 1}")
        step_desc = html.escape(beat.step_desc or beat.text)
        items_html.append(
            f"""<div class="{card_cls}">
  <div class="step-head">
    <span class="step-num">0{idx + 1}</span>
    <span class="step-badge">{badge}</span>
  </div>
  <div class="step-title">{step_title}</div>
  <div class="step-desc">{step_desc}</div>
</div>"""
        )

    steps_block = "\n".join(items_html)
    return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"/><style>
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
html, body {{
  width: {VIDEO_WIDTH}px; height: {VIDEO_HEIGHT}px;
  background: transparent; font-family: "Microsoft YaHei", "PingFang SC", sans-serif;
}}
.panel {{
  position: absolute; left: 110px; top: 186px; width: 1020px;
  display: flex; flex-direction: column; gap: 22px;
}}
.kicker {{
  display: inline-flex; align-items: center; gap: 10px; width: fit-content;
  padding: 8px 18px; border-radius: 999px;
  background: rgba(36,95,83,0.12); color: #245F53;
  border: 1.5px solid rgba(36,95,83,0.28);
  font-size: 16px; font-weight: 700; letter-spacing: 0.04em;
}}
.dot {{ width: 9px; height: 9px; border-radius: 50%; background: #A93226; }}
.step {{
  background: rgba(255,253,248,0.68);
  border: 1.5px solid rgba(110,94,72,0.18);
  border-left: 5px solid rgba(110,94,72,0.22);
  border-radius: 20px;
  padding: 24px 28px;
  opacity: 0.56;
}}
.step.done {{
  opacity: 0.72;
  border-left-color: rgba(36,95,83,0.58);
}}
.step.active {{
  background: #FFFDF8;
  border-color: rgba(169,50,38,0.32);
  border-left: 6px solid #A93226;
  box-shadow: 0 20px 44px rgba(45,36,24,0.13);
  opacity: 1;
}}
.step-head {{
  display: flex; align-items: center; justify-content: space-between;
  margin-bottom: 10px;
}}
.step-num {{
  font-size: 16px; font-weight: 800; color: #5C574F; letter-spacing: 0.06em;
}}
.step.active .step-num {{ color: #A93226; }}
.step-badge {{
  font-size: 14px; font-weight: 700; padding: 4px 12px; border-radius: 999px;
  background: rgba(92,87,79,0.12); color: #5C574F;
}}
.step.done .step-badge {{ background: rgba(36,95,83,0.12); color: #245F53; }}
.step.active .step-badge {{ background: #A93226; color: #FFFFFF; }}
.step-title {{
  font-size: 28px; font-weight: 800; color: #1E293B; line-height: 1.3; margin-bottom: 8px;
}}
.step-desc {{
  font-size: 20px; font-weight: 500; color: #475569; line-height: 1.5;
}}
.hint {{
  margin-top: 6px; font-size: 16px; color: #5C574F; font-weight: 600;
  padding-left: 4px;
}}
</style></head><body>
<div class="panel">
  <div class="kicker"><span class="dot"></span>当前演示步骤 · 微信小程序参会端</div>
  {steps_block}
  <div class="hint">右侧为实时运行的小程序界面，步骤随讲解自动切换</div>
</div>
</body></html>"""


def _intro_card_html(variant: str) -> str:
    if variant == "a":
        kicker = "「AI+校园服务」创新竞赛 · 选题 3"
        h1 = "ConfMind 智会通"
        h2 = "PTU 学术会议会务服务系统"
        pills = ["网页主办方工作台", "微信小程序参会端", "离线有据 AI 问答"]
    else:
        kicker = "一套线上双端流程 · 替代纸质表单与临时群聊"
        h1 = "从报名到核销的全链路闭环"
        h2 = "在线报名 · 扫码核销 · 议程冲突提醒 · 人工审批公告"
        pills = ["四套网页书院皮肤", "宣纸 / 夜灯小程序双主题", "全部数据均为虚构模拟"]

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


def _outro_card_html(variant: str) -> str:
    if variant == "a":
        return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"/><style>{_BASE_STYLE}
.center {{
  position: absolute; inset: 0; display: flex; flex-direction: column;
  align-items: center; justify-content: center; text-align: center; padding: 80px;
}}
h1 {{ font-size: 64px; font-weight: 900; color: #1E293B; margin-bottom: 16px; }}
h2 {{ font-size: 28px; color: #245F53; font-weight: 600; margin-bottom: 46px; }}
.cards {{ display: grid; grid-template-columns: repeat(3, 360px); gap: 28px; margin-bottom: 34px; }}
.card {{
  background: #FFFDF8; border: 2px solid #D8D1C4; border-radius: 22px; padding: 32px 24px;
  box-shadow: 0 14px 32px rgba(45,36,24,0.10);
}}
.num {{ font-size: 52px; font-weight: 900; color: #A93226; margin-bottom: 8px; }}
.lbl {{ font-size: 22px; font-weight: 700; color: #1E293B; }}
.sub {{ font-size: 16px; color: #64748B; margin-top: 8px; line-height: 1.45; }}
.note {{ font-size: 18px; color: #5C574F; font-weight: 600; }}
</style></head><body><div class="bg"><div class="grid"></div>
<div class="center">
  <h1>ConfMind 智会通</h1>
  <h2>好用、省心、稳定可靠的 PTU 学术会议会务服务系统</h2>
  <div class="cards">
    <div class="card"><div class="num">42</div><div class="lbl">后端自动化验证通过</div><div class="sub">报名防重 · 核销不重算 · 安全表格导出</div></div>
    <div class="card"><div class="num">30</div><div class="lbl">网页工作台验证通过</div><div class="sub">四套主题 · 真实浏览器全流程实测</div></div>
    <div class="card"><div class="num">12</div><div class="lbl">小程序端验证通过</div><div class="sub">H5 与微信真机双端实测通过</div></div>
  </div>
  <div class="note">共 84 项自动化验证全部通过 · 全程虚构模拟数据演示</div>
</div>
</div></body></html>"""

    pills = ["全程虚构模拟数据", "源码与说明文档严格一致"]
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
h1 {{ font-size: 68px; font-weight: 900; color: #1E293B; letter-spacing: -0.01em; margin-bottom: 20px; }}
h2 {{ font-size: 32px; font-weight: 600; color: #245F53; margin-bottom: 42px; }}
.pills {{ display: flex; gap: 18px; flex-wrap: wrap; justify-content: center; }}
.pill {{
  background: #FFFDF8; color: #334155; font-size: 20px; font-weight: 700;
  padding: 12px 24px; border-radius: 14px; border: 1.5px solid #D8D1C4;
  box-shadow: 0 10px 26px rgba(45,36,24,0.08);
}}
</style></head><body><div class="bg"><div class="grid"></div>
<div class="center">
  <div class="kicker">PTU 学术会议会务服务系统</div>
  <h1>感谢各位评委老师审阅与指导</h1>
  <h2>ConfMind 智会通 · 网页与微信小程序双端协同</h2>
  <div class="pills">{pills_html}</div>
</div>
</div></body></html>"""


def render_all_cards(build_dir: Path) -> list[Path]:
    """Render all backdrops, headers, step guides, and title/outro cards to build_dir/cards."""
    cards_dir = build_dir / "cards"
    cards_dir.mkdir(parents=True, exist_ok=True)
    outputs: list[Path] = []

    with ChromeCdpSession(width=VIDEO_WIDTH, height=VIDEO_HEIGHT) as cdp:
        jobs: list[tuple[str, str, bool]] = [
            ("bg_web_light.png", _bg_web_html(), False),
            ("bg_mobile_light.png", _bg_mobile_html(), False),
            ("bg_dual_light.png", _bg_dual_html(), False),
            ("card_01_intro_a.png", _intro_card_html("a"), False),
            ("card_01_intro_b.png", _intro_card_html("b"), False),
            ("card_09_outro_a.png", _outro_card_html("a"), False),
            ("card_09_outro_b.png", _outro_card_html("b"), False),
        ]
        for scene in SCENES:
            if scene.layout in ("web", "mobile", "dual"):
                jobs.append((f"header_{scene.id}.png", _header_html(scene), True))
            if scene.layout == "mobile":
                for idx in range(len(scene.beats)):
                    jobs.append(
                        (f"steps_{scene.id}_b{idx}.png", _mobile_steps_html(scene, idx), True)
                    )

        for filename, html_doc, transparent in jobs:
            out = cards_dir / filename
            cdp.render_html_to_png(
                html_doc,
                out,
                width=VIDEO_WIDTH,
                height=VIDEO_HEIGHT,
                transparent=transparent,
                wait_ms=180,
            )
            outputs.append(out)
    return outputs
