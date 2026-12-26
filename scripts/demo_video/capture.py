"""Capture live Web and Mobile H5 video clips for ConfMind demo video via Chrome CDP."""

from __future__ import annotations

import json
import time
import urllib.request
from pathlib import Path

from scripts.cdp_client import ChromeCdpSession, FrameClipRecorder, start_isolated_servers
from scripts.demo_video.script_data import LAYOUT_GEOMETRY


def _sleep_remaining(t0: float, target_dur: float) -> None:
    rem = target_dur - (time.monotonic() - t0)
    if rem > 0.05:
        time.sleep(rem)


def _unlock_web_organizer(cdp: ChromeCdpSession, backend_url: str) -> None:
    cdp.navigate(f"{backend_url}/", wait_ms=400)
    cdp.eval_js("sessionStorage.setItem('confmind_organizer_token_v1', 'ptu-demo-2026');")
    cdp.navigate(f"{backend_url}/", wait_ms=900)


def _switch_theme(cdp: ChromeCdpSession, theme_id: str) -> None:
    cdp.move_click_selector('[data-testid="theme-palette-btn"]', wait_ms=350)
    cdp.move_click_selector(f'[data-testid="theme-option-{theme_id}"]', wait_ms=250)
    cdp.wait_for_js(f"document.documentElement.dataset.theme === '{theme_id}'", timeout_sec=5.0)


def _record_web_overview(
    cdp: ChromeCdpSession,
    backend_url: str,
    raw_dir: Path,
    dur: float,
) -> Path:
    g = LAYOUT_GEOMETRY["web"]
    cdp.set_viewport(g["web_w"], g["web_h"], mobile=False)
    cdp.navigate(f"{backend_url}/", wait_ms=900)
    cdp.install_cursor_overlay()
    rec = FrameClipRecorder(cdp, raw_dir / "frames_02_web")
    t0 = time.monotonic()
    rec.start()
    try:
        time.sleep(max(1.2, dur * 0.22))
        _switch_theme(cdp, "midnight")
        time.sleep(max(0.8, dur * 0.14))
        _switch_theme(cdp, "sky")
        time.sleep(0.45)
        _switch_theme(cdp, "scholar")
        if not cdp.move_click_selector('[data-testid="bento-card-agenda"]', wait_ms=750):
            cdp.move_click_selector('[data-testid="nav-tab-agenda"]', wait_ms=750)
        time.sleep(max(0.8, dur * 0.15))
        _sleep_remaining(t0, dur)
    finally:
        out_mp4 = rec.stop_and_encode(
            raw_dir / "02_web_overview_web.mp4", dur, width=g["web_w"], height=g["web_h"]
        )
    return out_mp4


def _record_dual_checkin(
    cdp: ChromeCdpSession,
    backend_url: str,
    h5_url: str,
    raw_dir: Path,
    dur: float,
) -> tuple[Path, Path]:
    g = LAYOUT_GEOMETRY["dual"]
    # Mobile side: register attendee -> view QR pass
    cdp.set_viewport(g["mob_w"], g["mob_h"], mobile=True)
    cdp.navigate(f"{h5_url}/#/pages/home/index", wait_ms=900)
    cdp.install_cursor_overlay()
    mob_rec = FrameClipRecorder(cdp, raw_dir / "frames_03_mob")
    t0 = time.monotonic()
    mob_rec.start()
    try:
        time.sleep(0.8)
        cdp.fill_by_placeholder("姓名", "陈演演示")
        cdp.fill_by_placeholder("院系", "PTU 软件学院")
        cdp.fill_by_placeholder("虚构联系方式", "video-demo@ptu-demo.example")
        time.sleep(0.5)
        cdp.move_click_text("提交报名并生成电子参会证", wait_ms=1100)
        time.sleep(0.9)
        cdp.navigate(f"{h5_url}/#/pages/checkin/index", wait_ms=900)
        _sleep_remaining(t0, dur)
    finally:
        mob_mp4 = mob_rec.stop_and_encode(
            raw_dir / "03_dual_checkin_mobile.mp4", dur, width=g["mob_w"], height=g["mob_h"]
        )

    # Fetch newly created checkin code for Web desk check-in
    req = urllib.request.Request(
        f"{backend_url}/api/v1/conferences/PTU-2026/registrations",
        headers={"X-Organizer-Token": "ptu-demo-2026"},
    )
    regs = json.loads(urllib.request.urlopen(req, timeout=10).read().decode("utf-8"))
    target_code = next(
        (r["checkin_code"] for r in regs if r.get("contact") == "video-demo@ptu-demo.example"),
        "CF-100002",
    )

    # Web side: unlock -> check-in desk -> vermilion stamp
    cdp.set_viewport(g["web_w"], g["web_h"], mobile=False)
    _unlock_web_organizer(cdp, backend_url)
    cdp.install_cursor_overlay()
    web_rec = FrameClipRecorder(cdp, raw_dir / "frames_03_web")
    t1 = time.monotonic()
    web_rec.start()
    try:
        if not cdp.move_click_selector('[data-testid="bento-card-checkin"]', wait_ms=700):
            cdp.move_click_selector('[data-testid="nav-tab-checkin"]', wait_ms=700)
        time.sleep(0.6)
        cdp.fill_by_placeholder("CF-", target_code)
        time.sleep(0.5)
        cdp.move_click_text("立即核销", wait_ms=1200)
        time.sleep(1.2)
        cdp.move_click_selector('[data-testid="nav-tab-overview"]', wait_ms=500)
        _sleep_remaining(t1, dur)
    finally:
        web_mp4 = web_rec.stop_and_encode(
            raw_dir / "03_dual_checkin_web.mp4", dur, width=g["web_w"], height=g["web_h"]
        )

    return web_mp4, mob_mp4


def _record_web_manage(
    cdp: ChromeCdpSession,
    backend_url: str,
    raw_dir: Path,
    dur: float,
) -> Path:
    g = LAYOUT_GEOMETRY["web"]
    cdp.set_viewport(g["web_w"], g["web_h"], mobile=False)
    _unlock_web_organizer(cdp, backend_url)
    cdp.install_cursor_overlay()
    rec = FrameClipRecorder(cdp, raw_dir / "frames_04_web")
    t0 = time.monotonic()
    rec.start()
    try:
        cdp.move_click_selector('[data-testid="nav-tab-agenda"]', wait_ms=900)
        time.sleep(max(1.0, dur * 0.25))
        cdp.move_click_selector('[data-testid="nav-tab-registrations"]', wait_ms=900)
        time.sleep(max(1.0, dur * 0.25))
        cdp.move_click_selector('[data-testid="nav-tab-materials"]', wait_ms=900)
        time.sleep(max(0.8, dur * 0.2))
        _sleep_remaining(t0, dur)
    finally:
        out_mp4 = rec.stop_and_encode(
            raw_dir / "04_web_manage_web.mp4", dur, width=g["web_w"], height=g["web_h"]
        )
    return out_mp4


def _record_dual_muse_and_mp(
    cdp: ChromeCdpSession,
    backend_url: str,
    h5_url: str,
    raw_dir: Path,
    dur: float,
) -> tuple[Path, Path]:
    g = LAYOUT_GEOMETRY["dual"]
    # Web side: Muse AI Q&A + Announcement draft approval + Ctrl+K
    cdp.set_viewport(g["web_w"], g["web_h"], mobile=False)
    _unlock_web_organizer(cdp, backend_url)
    cdp.install_cursor_overlay()
    web_rec = FrameClipRecorder(cdp, raw_dir / "frames_05_web")
    t0 = time.monotonic()
    web_rec.start()
    try:
        cdp.move_click_selector('[data-testid="open-muse-btn"]', wait_ms=700)
        time.sleep(0.5)
        cdp.move_click_text("签到态势速报", wait_ms=1300)
        time.sleep(1.0)
        cdp.move_click_text("草拟会务公告", wait_ms=1100)
        time.sleep(0.9)
        cdp.move_click_text("批准并发布", wait_ms=1000)
        _sleep_remaining(t0, dur)
    finally:
        web_mp4 = web_rec.stop_and_encode(
            raw_dir / "05_muse_and_mp_web.mp4", dur, width=g["web_w"], height=g["web_h"]
        )

    # Mobile side: Agenda bookmarks overlap conflict + AI Q&A
    cdp.set_viewport(g["mob_w"], g["mob_h"], mobile=True)
    cdp.navigate(f"{h5_url}/#/pages/agenda/index", wait_ms=900)
    cdp.install_cursor_overlay()
    mob_rec = FrameClipRecorder(cdp, raw_dir / "frames_05_mob")
    t1 = time.monotonic()
    mob_rec.start()
    try:
        time.sleep(0.8)
        # Bookmark two overlapping sessions (分论坛 A 14:00-15:30 and 分论坛 B 14:30-16:00)
        cdp.eval_js(
            """
            const cards = Array.from(document.querySelectorAll('.cm-card'));
            for (const c of cards) {
              if (c.innerText.includes('14:00') || c.innerText.includes('14:30')) {
                const btn = Array.from(c.querySelectorAll('.cm-chip')).find(el => el.innerText.trim() === '收藏');
                if (btn) btn.click();
              }
            }
            """
        )
        time.sleep(1.6)
        cdp.navigate(f"{h5_url}/#/pages/materials/index", wait_ms=900)
        cdp.move_click_text("签到地点与流程是什么？", wait_ms=1200)
        _sleep_remaining(t1, dur)
    finally:
        mob_mp4 = mob_rec.stop_and_encode(
            raw_dir / "05_muse_and_mp_mobile.mp4", dur, width=g["mob_w"], height=g["mob_h"]
        )

    return web_mp4, mob_mp4


def capture_scenes(
    repo_root: Path,
    build_dir: Path,
    *,
    only_scene: str | None = None,
) -> dict:
    """Record live raw clips for all interactive scenes matching TTS manifest durations."""
    manifest = json.loads((build_dir / "tts_manifest.json").read_text(encoding="utf-8"))
    raw_dir = build_dir / "raw"
    raw_dir.mkdir(parents=True, exist_ok=True)
    db_path = build_dir / "video_demo.db"
    if db_path.exists():
        db_path.unlink()

    captured: dict[str, list[str]] = {}
    with (
        start_isolated_servers(repo_root, db_path, prefer_port=8000, add_overlap_session=True) as (
            backend_url,
            h5_url,
        ),
        ChromeCdpSession(width=1500, height=844) as cdp,
    ):
        for scene in manifest["scenes"]:
            sid = scene["id"]
            dur = float(scene["duration"])
            if only_scene and sid != only_scene:
                continue
            if sid == "02_web_overview":
                p = _record_web_overview(cdp, backend_url, raw_dir, dur)
                captured[sid] = [str(p)]
            elif sid == "03_dual_checkin":
                w, m = _record_dual_checkin(cdp, backend_url, h5_url, raw_dir, dur)
                captured[sid] = [str(w), str(m)]
            elif sid == "04_web_manage":
                p = _record_web_manage(cdp, backend_url, raw_dir, dur)
                captured[sid] = [str(p)]
            elif sid == "05_muse_and_mp":
                w, m = _record_dual_muse_and_mp(cdp, backend_url, h5_url, raw_dir, dur)
                captured[sid] = [str(w), str(m)]
    return {"captured": captured}
