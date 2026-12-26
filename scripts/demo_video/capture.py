"""Capture beat-synchronized live Web and Mobile H5 clips for ConfMind demo video via Chrome CDP."""

from __future__ import annotations

import contextlib
import json
import time
import urllib.error
import urllib.request
from pathlib import Path

from scripts.cdp_client import ChromeCdpSession, FrameClipRecorder, start_isolated_servers
from scripts.demo_video.script_data import LAYOUT_GEOMETRY

DEMO_CONFERENCE = "PTU-2026"
ORGANIZER_TOKEN = "ptu-demo-2026"
DEMO_ATTENDEE_NAME = "陈演演示"
DEMO_ATTENDEE_ORG = "PTU 软件学院"
DEMO_ATTENDEE_CONTACT = "video-demo@ptu-demo.example"


def _wait_until(t0: float, target_offset: float) -> None:
    rem = target_offset - (time.monotonic() - t0)
    if rem > 0.02:
        time.sleep(rem)


def _beat_window(beats: list[dict], idx: int, fallback_dur: float) -> tuple[float, float]:
    if not beats or idx >= len(beats):
        return (0.0, fallback_dur)
    b = beats[idx]
    start = float(b["localStart"])
    end = start + float(b["duration"])
    return (start, min(fallback_dur, end))


def _unlock_web_organizer(cdp: ChromeCdpSession, backend_url: str) -> None:
    cdp.navigate(f"{backend_url}/", wait_ms=400)
    cdp.eval_js(f"sessionStorage.setItem('confmind_organizer_token_v1', '{ORGANIZER_TOKEN}');")
    cdp.navigate(f"{backend_url}/", wait_ms=900)


def _lock_web_organizer(cdp: ChromeCdpSession, backend_url: str) -> None:
    cdp.navigate(f"{backend_url}/", wait_ms=400)
    cdp.eval_js("sessionStorage.removeItem('confmind_organizer_token_v1');")
    cdp.navigate(f"{backend_url}/", wait_ms=900)


def _switch_theme(cdp: ChromeCdpSession, theme_id: str) -> None:
    cdp.move_click_selector('[data-testid="theme-palette-btn"]', wait_ms=320)
    cdp.move_click_selector(f'[data-testid="theme-option-{theme_id}"]', wait_ms=260)
    cdp.wait_for_js(f"document.documentElement.dataset.theme === '{theme_id}'", timeout_sec=5.0)


def _api_json(url: str, *, method: str = "GET", payload: dict | None = None, token: str | None = None):
    headers: dict[str, str] = {}
    if token:
        headers["X-Organizer-Token"] = token
    data = None
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=10) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _ensure_demo_state(
    backend_url: str,
    *,
    need_overlap: bool = False,
    need_demo_attendee: bool = False,
) -> None:
    if need_overlap:
        with contextlib.suppress(urllib.error.URLError, RuntimeError, OSError):
            overview = _api_json(f"{backend_url}/api/v1/conferences/{DEMO_CONFERENCE}/overview")
            titles = [s.get("title", "") for s in overview.get("sessions", [])]
            if not any("分论坛 B" in t for t in titles):
                _api_json(
                    f"{backend_url}/api/v1/conferences/{DEMO_CONFERENCE}/sessions",
                    method="POST",
                    token=ORGANIZER_TOKEN,
                    payload={
                        "title": "分论坛 B：可信大模型与智能体评测",
                        "speaker": "许清澜（虚构）",
                        "affiliation": "PTU 人工智能研究院",
                        "track": "智能体评测",
                        "room": "紫霄报告厅 B204",
                        "start_time": "2026-12-28 14:30",
                        "end_time": "2026-12-28 16:00",
                        "abstract": "面向高校科研与教学场景的智能体评测方法演示。",
                        "sort_order": 50,
                    },
                )
    if need_demo_attendee:
        with contextlib.suppress(urllib.error.URLError, RuntimeError, OSError):
            regs = _api_json(
                f"{backend_url}/api/v1/conferences/{DEMO_CONFERENCE}/registrations",
                token=ORGANIZER_TOKEN,
            )
            if not any(r.get("contact") == DEMO_ATTENDEE_CONTACT for r in regs):
                _api_json(
                    f"{backend_url}/api/v1/conferences/{DEMO_CONFERENCE}/registrations",
                    method="POST",
                    payload={
                        "name": DEMO_ATTENDEE_NAME,
                        "organization": DEMO_ATTENDEE_ORG,
                        "role": "参会代表",
                        "contact": DEMO_ATTENDEE_CONTACT,
                    },
                )


def _lookup_demo_checkin_code(backend_url: str) -> str:
    regs = _api_json(
        f"{backend_url}/api/v1/conferences/{DEMO_CONFERENCE}/registrations",
        token=ORGANIZER_TOKEN,
    )
    return next(
        (r["checkin_code"] for r in regs if r.get("contact") == DEMO_ATTENDEE_CONTACT),
        "CF-100002",
    )


def _download_registration_qr(backend_url: str, checkin_code: str, out_path: Path) -> Path:
    url = f"{backend_url}/api/v1/conferences/{DEMO_CONFERENCE}/registrations/{checkin_code}/qrcode"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(url, timeout=10) as resp:
        out_path.write_bytes(resp.read())
    return out_path


def _hover_ripple(cdp: ChromeCdpSession, selector: str, *, wait_ms: int = 400) -> bool:
    """Move the visual cursor over an element with a ripple, without clicking it."""
    hit = cdp.eval_js(
        f"""
        (() => {{
          const el = document.querySelector({json.dumps(selector)});
          if (!el) return null;
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) return null;
          const x = Math.round(r.left + r.width / 2);
          const y = Math.round(r.top + r.height / 2);
          if (window.__cmCursorMove) window.__cmCursorMove(x, y);
          if (window.__cmCursorRipple) window.__cmCursorRipple(x, y);
          return {{ x, y }};
        }})();
        """
    )
    if wait_ms > 0:
        time.sleep(wait_ms / 1000.0)
    return bool(hit)


def _click_agenda_bookmark_by_time(cdp: ChromeCdpSession, time_token: str, wait_ms: int = 500) -> bool:
    js = f"""
    (() => {{
      const token = {json.dumps(time_token)};
      const cards = Array.from(document.querySelectorAll('.cm-card'));
      const card = cards.find(c => (c.innerText || '').includes(token));
      if (!card) return null;
      const btn = Array.from(card.querySelectorAll('.cm-chip'))
        .find(el => (el.innerText || '').trim() === '收藏');
      if (!btn) return null;
      btn.scrollIntoView({{ block: 'center', inline: 'center' }});
      const r = btn.getBoundingClientRect();
      const x = Math.round(r.left + r.width / 2);
      const y = Math.round(r.top + r.height / 2);
      if (window.__cmCursorMove) window.__cmCursorMove(x, y);
      if (window.__cmCursorRipple) window.__cmCursorRipple(x, y);
      btn.click();
      return {{ x, y }};
    }})();
    """
    hit = cdp.eval_js(js)
    if wait_ms > 0:
        time.sleep(wait_ms / 1000.0)
    return bool(hit)


def _record_web_overview(
    cdp: ChromeCdpSession,
    backend_url: str,
    raw_dir: Path,
    dur: float,
    beats: list[dict],
) -> Path:
    g = LAYOUT_GEOMETRY["web"]
    cdp.set_viewport(g["web_w"], g["web_h"], mobile=False)
    cdp.navigate(f"{backend_url}/", wait_ms=1000)
    cdp.install_cursor_overlay()
    rec = FrameClipRecorder(cdp, raw_dir / "frames_02_web")
    b0_s, _b0_e = _beat_window(beats, 0, dur)
    b1_s, _b1_e = _beat_window(beats, 1, dur)
    b2_s, _b2_e = _beat_window(beats, 2, dur)

    t0 = time.monotonic()
    rec.start()
    try:
        # Beat 0: overview, QR popover, scroll down to ring & privacy note, scroll back
        _wait_until(t0, b0_s + 2.0)
        cdp.move_click_selector('[data-testid="overview-qr-trigger"]', wait_ms=400)
        _wait_until(t0, b0_s + 4.8)
        cdp.move_click_selector('[data-testid="overview-qr-trigger"]', wait_ms=300)
        cdp.smooth_scroll_to(280, wait_ms=550)
        _wait_until(t0, max(b0_s + 6.8, b1_s - 0.8))
        cdp.smooth_scroll_to(0, wait_ms=450)

        # Beat 1: switch all 4 themes with visible holds
        _wait_until(t0, b1_s + 0.1)
        _switch_theme(cdp, "midnight")
        _wait_until(t0, b1_s + 2.8)
        _switch_theme(cdp, "sky")
        _wait_until(t0, b1_s + 5.1)
        _switch_theme(cdp, "cream")
        _wait_until(t0, b1_s + 7.4)
        _switch_theme(cdp, "scholar")

        # Beat 2: open centered popup modal via "管理全部" -> expand to standalone tab
        _wait_until(t0, b2_s + 0.25)
        if not cdp.move_click_text("管理全部", wait_ms=550):
            cdp.move_click_selector('[data-testid="bento-card-agenda"]', wait_ms=550)
        _wait_until(t0, b2_s + 3.8)
        if not cdp.move_click_text("展开为独立分栏", wait_ms=650):
            cdp.move_click_selector('[data-testid="nav-tab-agenda"]', wait_ms=650)
        _wait_until(t0, dur)
    finally:
        out_mp4 = rec.stop_and_encode(
            raw_dir / "02_web_overview_web.mp4", dur, width=g["web_w"], height=g["web_h"]
        )
    return out_mp4


def _record_web_manage(
    cdp: ChromeCdpSession,
    backend_url: str,
    raw_dir: Path,
    dur: float,
    beats: list[dict],
) -> Path:
    g = LAYOUT_GEOMETRY["web"]
    cdp.set_viewport(g["web_w"], g["web_h"], mobile=False)
    _lock_web_organizer(cdp, backend_url)
    cdp.install_cursor_overlay()
    rec = FrameClipRecorder(cdp, raw_dir / "frames_03_web")
    b0_s, _b0_e = _beat_window(beats, 0, dur)
    b1_s, _b1_e = _beat_window(beats, 1, dur)
    b2_s, _b2_e = _beat_window(beats, 2, dur)
    b3_s, _b3_e = _beat_window(beats, 3, dur)

    t0 = time.monotonic()
    rec.start()
    try:
        # Beat 0: locked privacy shield -> unlock organizer token
        cdp.move_click_selector('[data-testid="nav-tab-registrations"]', wait_ms=650)
        _wait_until(t0, b0_s + 3.2)
        cdp.move_click_selector('[data-testid="organizer-lock-btn"]', wait_ms=450)
        cdp.move_click_text("填入演示口令", wait_ms=450)
        _wait_until(t0, b0_s + 5.8)
        cdp.move_click_text("验证并解锁", wait_ms=800)

        # Beat 1: search attendee + export CSV
        _wait_until(t0, b1_s + 0.3)
        cdp.fill_by_placeholder("搜索姓名、单位、联系方式或签到码", "林")
        _wait_until(t0, b1_s + 2.6)
        cdp.fill_by_placeholder("搜索姓名、单位、联系方式或签到码", "")
        _wait_until(t0, b1_s + 3.6)
        cdp.move_click_text("导出 CSV", wait_ms=700)

        # Beat 2: agenda search + live-create overlapping session 分论坛 B (2026-12-28 14:30-16:00)
        _wait_until(t0, b2_s + 0.1)
        cdp.move_click_selector('[data-testid="nav-tab-overview"]', wait_ms=320)
        if not cdp.move_click_selector('[data-testid="bento-card-agenda"]', wait_ms=550):
            cdp.move_click_selector('[data-testid="nav-tab-agenda"]', wait_ms=550)
        cdp.fill_by_placeholder("搜索题目 / 主讲人 / 会场", "分论坛")
        _wait_until(t0, b2_s + 2.2)
        cdp.fill_by_placeholder("搜索题目 / 主讲人 / 会场", "")
        cdp.move_click_text("新增议程", wait_ms=450)
        cdp.fill_by_selector("#cm-agenda-title", "分论坛 B：可信大模型与智能体评测", wait_ms=100)
        cdp.fill_by_selector("#cm-agenda-speaker", "许清澜（虚构）", wait_ms=80)
        cdp.fill_by_selector("#cm-agenda-affiliation", "PTU 人工智能研究院", wait_ms=80)
        cdp.fill_by_selector("#cm-agenda-track", "智能体评测", wait_ms=80)
        cdp.fill_by_selector("#cm-agenda-room", "紫霄报告厅 B204", wait_ms=80)
        cdp.fill_by_selector("#cm-agenda-start", "2026-12-28 14:30", wait_ms=80)
        cdp.fill_by_selector("#cm-agenda-end", "2026-12-28 16:00", wait_ms=80)
        cdp.fill_by_selector(
            "#cm-agenda-abstract",
            "面向高校科研与教学场景的智能体评测方法演示。",
            wait_ms=100,
        )
        _wait_until(t0, b2_s + 6.8)
        cdp.move_click_text("确认新增", wait_ms=700)
        cdp.wait_for_js("document.body.innerText.includes('分论坛 B')", timeout_sec=5.0)

        # Beat 3: materials tab -> stub window.open -> click download/view -> count +1
        _wait_until(t0, b3_s + 0.1)
        cdp.move_click_selector('[data-testid="nav-tab-materials"]', wait_ms=650)
        cdp.eval_js("window.open = () => null;")
        _wait_until(t0, b3_s + 1.9)
        cdp.move_click_text("下载 / 查看", wait_ms=800)
        _wait_until(t0, dur)
    finally:
        out_mp4 = rec.stop_and_encode(
            raw_dir / "03_web_manage_web.mp4", dur, width=g["web_w"], height=g["web_h"]
        )
    return out_mp4


def _record_mp_register(
    cdp: ChromeCdpSession,
    h5_url: str,
    raw_dir: Path,
    dur: float,
    beats: list[dict],
) -> Path:
    g = LAYOUT_GEOMETRY["mobile"]
    cdp.set_viewport(g["mob_w"], g["mob_h"], mobile=True)
    cdp.navigate(f"{h5_url}/#/pages/home/index", wait_ms=1000)
    cdp.install_cursor_overlay()
    rec = FrameClipRecorder(cdp, raw_dir / "frames_04_mob")
    b0_s, _b0_e = _beat_window(beats, 0, dur)
    b1_s, _b1_e = _beat_window(beats, 1, dur)
    b2_s, _b2_e = _beat_window(beats, 2, dur)

    t0 = time.monotonic()
    rec.start()
    try:
        # Beat 0: scroll registration card fully into view -> submit -> refill -> duplicate warning
        _wait_until(t0, b0_s + 0.4)
        cdp.eval_js(
            "window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });"
        )
        time.sleep(0.55)
        cdp.fill_by_placeholder("姓名", DEMO_ATTENDEE_NAME)
        cdp.fill_by_placeholder("院系", DEMO_ATTENDEE_ORG)
        cdp.fill_by_placeholder("虚构联系方式", DEMO_ATTENDEE_CONTACT)
        _wait_until(t0, b0_s + 2.2)
        cdp.move_click_text("提交报名并生成电子参会证", wait_ms=900)
        cdp.eval_js(
            "window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });"
        )
        _wait_until(t0, b0_s + 5.2)
        # Form resets on success; resubmit same contact to show friendly duplicate block
        cdp.fill_by_placeholder("姓名", DEMO_ATTENDEE_NAME)
        cdp.fill_by_placeholder("院系", DEMO_ATTENDEE_ORG)
        cdp.fill_by_placeholder("虚构联系方式", DEMO_ATTENDEE_CONTACT)
        cdp.move_click_text("提交报名并生成电子参会证", wait_ms=800)
        cdp.eval_js(
            "window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });"
        )

        # Beat 1: switch to electronic pass QR and select our newly registered attendee
        _wait_until(t0, b1_s + 0.1)
        cdp.navigate(f"{h5_url}/#/pages/checkin/index", wait_ms=900)
        cdp.install_cursor_overlay()
        cdp.wait_for_js(
            "!!document.querySelector('#passQrCanvas') && document.body.innerText.includes('陈演演示')",
            timeout_sec=5.0,
        )
        cdp.move_click_text(DEMO_ATTENDEE_NAME, wait_ms=400)
        cdp.smooth_scroll_to(0, wait_ms=300)

        # Beat 2: toggle night theme -> hold white QR frame -> toggle back to paper
        _wait_until(t0, b2_s + 0.6)
        cdp.move_click_text("夜灯", exact=True, wait_ms=450)
        _wait_until(t0, b2_s + 5.4)
        cdp.move_click_text("宣纸", exact=True, wait_ms=450)
        _wait_until(t0, dur)
    finally:
        out_mp4 = rec.stop_and_encode(
            raw_dir / "04_mp_register_mobile.mp4", dur, width=g["mob_w"], height=g["mob_h"]
        )
    return out_mp4


def _record_dual_checkin(
    backend_url: str,
    h5_url: str,
    raw_dir: Path,
    dur: float,
    beats: list[dict],
) -> tuple[Path, Path]:
    g = LAYOUT_GEOMETRY["dual"]
    target_code = _lookup_demo_checkin_code(backend_url)
    b0_s, _b0_e = _beat_window(beats, 0, dur)
    b1_s, _b1_e = _beat_window(beats, 1, dur)
    qr_png = _download_registration_qr(backend_url, target_code, raw_dir / "demo_pass_qr.png")

    with (
        ChromeCdpSession(width=g["web_w"], height=g["web_h"], mobile=False) as web_cdp,
        ChromeCdpSession(width=g["mob_w"], height=g["mob_h"], mobile=True) as mob_cdp,
    ):
        _unlock_web_organizer(web_cdp, backend_url)
        web_cdp.install_cursor_overlay()

        mob_cdp.navigate(f"{h5_url}/#/pages/checkin/index", wait_ms=1000)
        mob_cdp.install_cursor_overlay()
        # Select our newly registered attendee if not already active
        mob_cdp.move_click_text(DEMO_ATTENDEE_NAME, wait_ms=400)
        mob_cdp.smooth_scroll_to(0, wait_ms=250)

        web_rec = FrameClipRecorder(web_cdp, raw_dir / "frames_05_web")
        mob_rec = FrameClipRecorder(mob_cdp, raw_dir / "frames_05_mob")
        t0 = time.monotonic()
        web_rec.start()
        mob_rec.start()
        try:
            # Beat 0: open check-in desk -> show camera/image scan entries -> live-decode real QR PNG
            _wait_until(t0, b0_s + 0.4)
            if not web_cdp.move_click_selector('[data-testid="bento-card-checkin"]', wait_ms=650):
                web_cdp.move_click_selector('[data-testid="nav-tab-checkin"]', wait_ms=650)
            _wait_until(t0, b0_s + 2.4)  # viewer sees camera + image-scan entries
            _hover_ripple(web_cdp, '[data-testid="upload-qr-image-btn"]', wait_ms=600)
            _wait_until(t0, b0_s + 3.6)
            web_cdp.set_file_input_files('[data-testid="qr-image-input"]', [str(qr_png.resolve())])
            web_cdp.wait_for_js("(document.body.innerText || '').includes('已核销')", timeout_sec=4.0)
            # Click again -> repeat scan must not double-count
            _wait_until(t0, b0_s + 6.8)
            web_cdp.move_click_text("立即核销", wait_ms=900)

            # Beat 1: Mobile taps sync -> stamps live; Web returns to overview showing updated ring
            _wait_until(t0, b1_s + 0.3)
            mob_cdp.move_click_text("同步", exact=True, wait_ms=1000)
            _wait_until(t0, b1_s + 3.2)
            web_cdp.move_click_selector('[data-testid="nav-tab-overview"]', wait_ms=700)
            _wait_until(t0, b1_s + 4.8)
            mob_cdp.smooth_scroll_to(300, wait_ms=500)
            _wait_until(t0, dur)
        finally:
            web_mp4 = web_rec.stop_and_encode(
                raw_dir / "05_dual_checkin_web.mp4", dur, width=g["web_w"], height=g["web_h"]
            )
            mob_mp4 = mob_rec.stop_and_encode(
                raw_dir / "05_dual_checkin_mobile.mp4", dur, width=g["mob_w"], height=g["mob_h"]
            )

    return web_mp4, mob_mp4


def _record_web_muse_and_search(
    cdp: ChromeCdpSession,
    backend_url: str,
    raw_dir: Path,
    dur: float,
    beats: list[dict],
) -> Path:
    g = LAYOUT_GEOMETRY["web"]
    cdp.set_viewport(g["web_w"], g["web_h"], mobile=False)
    _unlock_web_organizer(cdp, backend_url)
    cdp.install_cursor_overlay()
    rec = FrameClipRecorder(cdp, raw_dir / "frames_06_web")
    b0_s, _b0_e = _beat_window(beats, 0, dur)
    b1_s, _b1_e = _beat_window(beats, 1, dur)

    t0 = time.monotonic()
    rec.start()
    try:
        # Beat 0: focus bottom CommandPill, search "分论坛", jump to result
        _wait_until(t0, b0_s + 0.6)
        cdp.move_click_selector(".cm-cmd-input", wait_ms=300)
        cdp.fill_by_selector(".cm-cmd-input", "分论坛", wait_ms=300)
        _wait_until(t0, b0_s + 4.1)
        cdp.move_click_selector(".cm-cmd-item", wait_ms=600)

        # Beat 1: open Muse sidebar -> generate check-in report -> scroll to view source cards
        _wait_until(t0, b1_s + 0.2)
        cdp.move_click_selector('[data-testid="open-muse-btn"]', wait_ms=650)
        _wait_until(t0, b1_s + 1.6)
        cdp.move_click_text("签到态势速报", wait_ms=1300)
        _wait_until(t0, b1_s + 5.8)
        cdp.eval_js(
            """
            const panes = Array.from(document.querySelectorAll('aside div'))
              .filter(el => el.scrollHeight > el.clientHeight + 40);
            if (panes.length) {
              const target = panes[panes.length - 1];
              target.scrollTo({ top: target.scrollHeight, behavior: 'smooth' });
            }
            """
        )
        _wait_until(t0, dur)
    finally:
        out_mp4 = rec.stop_and_encode(
            raw_dir / "06_web_muse_and_search_web.mp4", dur, width=g["web_w"], height=g["web_h"]
        )
    return out_mp4


def _record_dual_muse_announce(
    backend_url: str,
    h5_url: str,
    raw_dir: Path,
    dur: float,
) -> tuple[Path, Path]:
    g = LAYOUT_GEOMETRY["dual"]
    with (
        ChromeCdpSession(width=g["web_w"], height=g["web_h"], mobile=False) as web_cdp,
        ChromeCdpSession(width=g["mob_w"], height=g["mob_h"], mobile=True) as mob_cdp,
    ):
        _unlock_web_organizer(web_cdp, backend_url)
        web_cdp.install_cursor_overlay()
        web_cdp.move_click_selector('[data-testid="open-muse-btn"]', wait_ms=650)

        mob_cdp.navigate(f"{h5_url}/#/pages/home/index", wait_ms=1000)
        mob_cdp.install_cursor_overlay()
        mob_cdp.smooth_scroll_to(0, wait_ms=200)

        web_rec = FrameClipRecorder(web_cdp, raw_dir / "frames_07_web")
        mob_rec = FrameClipRecorder(mob_cdp, raw_dir / "frames_07_mob")
        t0 = time.monotonic()
        web_rec.start()
        mob_rec.start()
        try:
            _wait_until(t0, 0.6)
            web_cdp.move_click_text("草拟会务公告", wait_ms=1100)
            _wait_until(t0, 5.0)
            web_cdp.move_click_text("批准并发布", wait_ms=1000)
            _wait_until(t0, 7.2)
            mob_cdp.move_click_text("刷新概览", wait_ms=900)
            mob_cdp.smooth_scroll_to(140, wait_ms=500)
            _wait_until(t0, dur)
        finally:
            web_mp4 = web_rec.stop_and_encode(
                raw_dir / "07_dual_muse_announce_web.mp4", dur, width=g["web_w"], height=g["web_h"]
            )
            mob_mp4 = mob_rec.stop_and_encode(
                raw_dir / "07_dual_muse_announce_mobile.mp4", dur, width=g["mob_w"], height=g["mob_h"]
            )

    return web_mp4, mob_mp4


def _record_mp_conflict_and_ai(
    cdp: ChromeCdpSession,
    h5_url: str,
    raw_dir: Path,
    dur: float,
    beats: list[dict],
) -> Path:
    g = LAYOUT_GEOMETRY["mobile"]
    cdp.set_viewport(g["mob_w"], g["mob_h"], mobile=True)
    cdp.navigate(f"{h5_url}/#/pages/agenda/index", wait_ms=1000)
    cdp.install_cursor_overlay()
    rec = FrameClipRecorder(cdp, raw_dir / "frames_08_mob")
    b0_s, _b0_e = _beat_window(beats, 0, dur)
    b1_s, _b1_e = _beat_window(beats, 1, dur)

    t0 = time.monotonic()
    rec.start()
    try:
        # Beat 0: visibly bookmark 14:00 and live-created 14:30 -> scroll up to show conflict banner
        _wait_until(t0, b0_s + 1.0)
        _click_agenda_bookmark_by_time(cdp, "14:00", wait_ms=600)
        _wait_until(t0, b0_s + 3.4)
        _click_agenda_bookmark_by_time(cdp, "14:30", wait_ms=600)
        _wait_until(t0, b0_s + 5.0)
        cdp.smooth_scroll_to(0, wait_ms=500)

        # Beat 1: navigate to materials & AI Q&A -> quick question -> scroll & click material
        _wait_until(t0, b1_s + 0.1)
        cdp.navigate(f"{h5_url}/#/pages/materials/index", wait_ms=950)
        cdp.install_cursor_overlay()
        _wait_until(t0, b1_s + 1.4)
        cdp.move_click_text("签到地点与流程是什么？", wait_ms=1100)
        _wait_until(t0, b1_s + 5.8)
        cdp.smooth_scroll_to(480, wait_ms=550)
        cdp.move_click_text("查阅 / 复制链接", wait_ms=700)
        _wait_until(t0, dur)
    finally:
        out_mp4 = rec.stop_and_encode(
            raw_dir / "08_mp_conflict_and_ai_mobile.mp4", dur, width=g["mob_w"], height=g["mob_h"]
        )
    return out_mp4


def capture_scenes(
    repo_root: Path,
    build_dir: Path,
    *,
    only_scene: str | None = None,
) -> dict:
    """Record live raw clips for all interactive scenes synced to TTS beat timings."""
    manifest = json.loads((build_dir / "tts_manifest.json").read_text(encoding="utf-8"))
    raw_dir = build_dir / "raw"
    raw_dir.mkdir(parents=True, exist_ok=True)
    db_path = build_dir / "video_demo.db"
    if db_path.exists():
        db_path.unlink()

    captured: dict[str, list[str]] = {}
    with (
        start_isolated_servers(repo_root, db_path, prefer_port=8000, add_overlap_session=False) as (
            backend_url,
            h5_url,
        ),
        ChromeCdpSession(width=1500, height=844) as cdp,
    ):
        for scene in manifest["scenes"]:
            sid = scene["id"]
            dur = float(scene["duration"])
            beats = scene.get("beats", [])
            if only_scene and sid != only_scene:
                continue

            if sid == "02_web_overview":
                p = _record_web_overview(cdp, backend_url, raw_dir, dur, beats)
                captured[sid] = [str(p)]
            elif sid == "03_web_manage":
                p = _record_web_manage(cdp, backend_url, raw_dir, dur, beats)
                captured[sid] = [str(p)]
            elif sid == "04_mp_register":
                p = _record_mp_register(cdp, h5_url, raw_dir, dur, beats)
                captured[sid] = [str(p)]
            elif sid == "05_dual_checkin":
                _ensure_demo_state(backend_url, need_demo_attendee=True)
                w, m = _record_dual_checkin(backend_url, h5_url, raw_dir, dur, beats)
                captured[sid] = [str(w), str(m)]
            elif sid == "06_web_muse_and_search":
                _ensure_demo_state(backend_url, need_overlap=True)
                p = _record_web_muse_and_search(cdp, backend_url, raw_dir, dur, beats)
                captured[sid] = [str(p)]
            elif sid == "07_dual_muse_announce":
                w, m = _record_dual_muse_announce(backend_url, h5_url, raw_dir, dur)
                captured[sid] = [str(w), str(m)]
            elif sid == "08_mp_conflict_and_ai":
                _ensure_demo_state(backend_url, need_overlap=True)
                p = _record_mp_conflict_and_ai(cdp, h5_url, raw_dir, dur, beats)
                captured[sid] = [str(p)]
    return {"captured": captured}
