"""CLI entrypoint for the ConfMind 5-minute demo video production pipeline."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from scripts.demo_video.bgm_gen import generate_ambient_bgm
from scripts.demo_video.capture import capture_scenes
from scripts.demo_video.cards import render_all_cards
from scripts.demo_video.compose import compose_final_video, generate_qa_report
from scripts.demo_video.script_data import (
    DEFAULT_TTS_RATE,
    DEFAULT_TTS_VOICE,
    MAX_DURATION_SEC,
    validate_storyboard,
)
from scripts.demo_video.tts_gen import generate_all_tts

REPO_ROOT = Path(__file__).resolve().parents[2]
BUILD_DIR = REPO_ROOT / "work" / "demo_video_build"
OUTPUT_DIR = REPO_ROOT / "outputs" / "demo-video"
OUTPUT_MP4 = OUTPUT_DIR / "ConfMind-Demo.mp4"
OUTPUT_SRT = OUTPUT_DIR / "subtitles" / "ConfMind-Demo.srt"
CONTACT_SHEET = OUTPUT_DIR / "qa-contact-sheet.jpg"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build ConfMind <=5-minute 1080p demo video.")
    parser.add_argument(
        "--stage",
        choices=("all", "tts", "bgm", "cards", "capture", "compose", "qa"),
        default="all",
    )
    parser.add_argument("--scene", help="Optional single scene ID for capture stage.")
    parser.add_argument("--voice", default=DEFAULT_TTS_VOICE)
    parser.add_argument("--rate", default=DEFAULT_TTS_RATE)
    parser.add_argument("--force-tts", action="store_true")
    args = parser.parse_args(argv)

    errors = validate_storyboard()
    if errors:
        raise SystemExit("Storyboard validation failed:\n- " + "\n- ".join(errors))

    BUILD_DIR.mkdir(parents=True, exist_ok=True)
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    stage = args.stage
    if stage in {"all", "tts"}:
        print("[1/6] Generating TTS narration and subtitles...", flush=True)
        manifest = generate_all_tts(
            BUILD_DIR, OUTPUT_SRT, voice=args.voice, rate=args.rate, force=args.force_tts
        )
        print(
            f"      TTS done: total={manifest['totalDuration']:.2f}s, voice={manifest['voice']}",
            flush=True,
        )
        if manifest["totalDuration"] >= MAX_DURATION_SEC:
            raise SystemExit(
                f"Total duration {manifest['totalDuration']:.2f}s exceeds {MAX_DURATION_SEC}s limit."
            )

    if stage in {"all", "bgm"}:
        print("[2/6] Synthesizing gentle pentatonic ambient BGM...", flush=True)
        manifest = json.loads((BUILD_DIR / "tts_manifest.json").read_text(encoding="utf-8"))
        bgm_path = generate_ambient_bgm(BUILD_DIR / "bgm.wav", float(manifest["totalDuration"]) + 1.0)
        print(f"      BGM done: {bgm_path}", flush=True)

    if stage in {"all", "cards"}:
        print("[3/6] Rendering 1920x1080 studio backdrops and cards...", flush=True)
        cards = render_all_cards(BUILD_DIR)
        print(f"      Cards done: {len(cards)} PNG assets", flush=True)

    if stage in {"all", "capture"}:
        print("[4/6] Capturing live Web + Mobile H5 clips via Chrome CDP...", flush=True)
        res = capture_scenes(REPO_ROOT, BUILD_DIR, only_scene=args.scene)
        print(f"      Capture done: scenes={list(res['captured'].keys())}", flush=True)

    if stage in {"all", "compose"}:
        print("[5/6] Composing final 1080p MP4 with hard ASS subtitles & mixed BGM...", flush=True)
        out = compose_final_video(BUILD_DIR, OUTPUT_MP4)
        print(f"      Compose done: {out}", flush=True)

    if stage in {"all", "qa"}:
        print("[6/6] Running ffprobe QA and generating 4x3 contact sheet...", flush=True)
        report = generate_qa_report(OUTPUT_MP4, BUILD_DIR, CONTACT_SHEET)
        print(json.dumps(report, ensure_ascii=False, indent=2), flush=True)

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
