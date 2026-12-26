"""Composite backdrops, live captures, headers, step guides, BGM, and ASS subtitles into 1080p MP4."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

from scripts.demo_video.bgm_gen import generate_ambient_bgm
from scripts.demo_video.script_data import (
    LAYOUT_GEOMETRY,
    VIDEO_FPS,
    VIDEO_HEIGHT,
    VIDEO_WIDTH,
)
from scripts.demo_video.tts_gen import probe_duration


def _run_ffmpeg(cmd: list[str], *, cwd: Path | None = None) -> None:
    res = subprocess.run(cmd, check=False, cwd=str(cwd) if cwd else None, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"ffmpeg failed ({res.returncode}): {res.stderr[-1600:]}")


def _ensure_bgm(bgm_wav: Path, total_dur: float) -> None:
    """Regenerate ambient BGM if missing or shorter than required video duration."""
    min_needed = total_dur + 0.5
    if bgm_wav.is_file():
        try:
            if probe_duration(bgm_wav) >= min_needed:
                return
        except (subprocess.SubprocessError, ValueError, OSError):
            pass
    generate_ambient_bgm(bgm_wav, total_dur + 1.5)


def _render_card_segment(scene_meta: dict, cards_dir: Path, out_mp4: Path) -> None:
    dur = float(scene_meta["duration"])
    sid = scene_meta["id"]
    pair_map = {
        "01_intro": ("card_01_intro_a.png", "card_01_intro_b.png", 0.40, 0.35),
        "09_outro": ("card_09_outro_a.png", "card_09_outro_b.png", 0.35, 0.65),
    }
    if sid in pair_map:
        img_a, img_b, fade_in, fade_out = pair_map[sid]
        beats = scene_meta.get("beats", [])
        split = float(beats[0]["localEnd"]) - 0.10 if beats else dur * 0.48
        split = max(1.5, min(dur - 1.5, split))
        fade_d = 0.45
        vf = (
            f"[0:v]scale={VIDEO_WIDTH}:{VIDEO_HEIGHT},fps={VIDEO_FPS},format=yuv420p,setsar=1[va];"
            f"[1:v]scale={VIDEO_WIDTH}:{VIDEO_HEIGHT},fps={VIDEO_FPS},format=yuv420p,setsar=1[vb];"
            f"[va][vb]xfade=transition=fade:duration={fade_d:.3f}:offset={split:.3f},"
            f"fade=t=in:st=0:d={fade_in:.2f},fade=t=out:st={max(0.0, dur - fade_out):.3f}:d={fade_out:.2f}[v]"
        )
        _run_ffmpeg([
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-loop", "1", "-t", f"{split + fade_d:.3f}", "-i", str(cards_dir / img_a),
            "-loop", "1", "-t", f"{max(1.0, dur - split):.3f}", "-i", str(cards_dir / img_b),
            "-filter_complex", vf, "-map", "[v]", "-an", "-t", f"{dur:.3f}", "-r", str(VIDEO_FPS),
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", str(out_mp4),
        ])
        return

    vf = (
        f"scale={VIDEO_WIDTH}:{VIDEO_HEIGHT},fps={VIDEO_FPS},format=yuv420p,setsar=1,"
        f"fade=t=in:st=0:d=0.35,fade=t=out:st={max(0.0, dur - 0.55):.3f}:d=0.55"
    )
    _run_ffmpeg([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-loop", "1", "-t", f"{dur:.3f}", "-i", str(cards_dir / "card_09_outro_a.png"),
        "-vf", vf, "-an", "-t", f"{dur:.3f}", "-r", str(VIDEO_FPS),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", str(out_mp4),
    ])


def _render_web_segment(scene_meta: dict, cards_dir: Path, raw_dir: Path, out_mp4: Path) -> None:
    dur = float(scene_meta["duration"])
    sid = scene_meta["id"]
    g = LAYOUT_GEOMETRY["web"]
    vf = (
        f"[0:v]scale={VIDEO_WIDTH}:{VIDEO_HEIGHT},fps={VIDEO_FPS},format=rgba[bg];"
        f"[1:v]fps={VIDEO_FPS},scale={g['web_w']}:{g['web_h']},format=rgba[web];"
        f"[2:v]fps={VIDEO_FPS},format=rgba[hdr];"
        f"[bg][web]overlay={g['web_x']}:{g['web_y']}:eof_action=repeat[s1];"
        f"[s1][hdr]overlay=0:0:eof_action=repeat,"
        f"fade=t=in:st=0:d=0.30,fade=t=out:st={max(0.0, dur - 0.25):.3f}:d=0.25,"
        f"format=yuv420p,setsar=1[v]"
    )
    _run_ffmpeg([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-loop", "1", "-t", f"{dur:.3f}", "-i", str(cards_dir / "bg_web_light.png"),
        "-i", str(raw_dir / f"{sid}_web.mp4"),
        "-loop", "1", "-t", f"{dur:.3f}", "-i", str(cards_dir / f"header_{sid}.png"),
        "-filter_complex", vf, "-map", "[v]", "-an", "-t", f"{dur:.3f}", "-r", str(VIDEO_FPS),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", str(out_mp4),
    ])


def _render_mobile_segment(scene_meta: dict, cards_dir: Path, raw_dir: Path, out_mp4: Path) -> None:
    dur = float(scene_meta["duration"])
    sid = scene_meta["id"]
    g = LAYOUT_GEOMETRY["mobile"]
    beats = scene_meta.get("beats", [])

    inputs: list[str] = [
        "-loop", "1", "-t", f"{dur:.3f}", "-i", str(cards_dir / "bg_mobile_light.png"),
        "-i", str(raw_dir / f"{sid}_mobile.mp4"),
        "-loop", "1", "-t", f"{dur:.3f}", "-i", str(cards_dir / f"header_{sid}.png"),
    ]
    filter_parts: list[str] = [
        f"[0:v]scale={VIDEO_WIDTH}:{VIDEO_HEIGHT},fps={VIDEO_FPS},format=rgba[bg]",
        f"[1:v]fps={VIDEO_FPS},scale={g['mob_w']}:{g['mob_h']},format=rgba[mob]",
        f"[2:v]fps={VIDEO_FPS},format=rgba[hdr]",
        f"[bg][mob]overlay={g['mob_x']}:{g['mob_y']}:eof_action=repeat[s1]",
        "[s1][hdr]overlay=0:0:eof_action=repeat[s2]",
    ]
    prev_label = "s2"
    for idx, beat in enumerate(beats):
        step_png = cards_dir / f"steps_{sid}_b{idx}.png"
        if not step_png.is_file():
            continue
        in_idx = 3 + idx
        inputs.extend(["-loop", "1", "-t", f"{dur:.3f}", "-i", str(step_png)])
        step_start = 0.0 if idx == 0 else float(beat["localStart"])
        step_end = dur if idx == len(beats) - 1 else float(beats[idx + 1]["localStart"])
        step_lbl = f"st{idx}"
        out_lbl = f"ov{idx}"
        filter_parts.append(f"[{in_idx}:v]fps={VIDEO_FPS},format=rgba[{step_lbl}]")
        filter_parts.append(
            f"[{prev_label}][{step_lbl}]overlay=0:0:eof_action=repeat:"
            f"enable='between(t,{step_start:.3f},{step_end:.3f})'[{out_lbl}]"
        )
        prev_label = out_lbl

    filter_parts.append(
        f"[{prev_label}]fade=t=in:st=0:d=0.30,fade=t=out:st={max(0.0, dur - 0.25):.3f}:d=0.25,"
        "format=yuv420p,setsar=1[v]"
    )
    _run_ffmpeg([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        *inputs,
        "-filter_complex", ";".join(filter_parts),
        "-map", "[v]", "-an", "-t", f"{dur:.3f}", "-r", str(VIDEO_FPS),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", str(out_mp4),
    ])


def _render_dual_segment(scene_meta: dict, cards_dir: Path, raw_dir: Path, out_mp4: Path) -> None:
    dur = float(scene_meta["duration"])
    sid = scene_meta["id"]
    g = LAYOUT_GEOMETRY["dual"]
    vf = (
        f"[0:v]scale={VIDEO_WIDTH}:{VIDEO_HEIGHT},fps={VIDEO_FPS},format=rgba[bg];"
        f"[1:v]fps={VIDEO_FPS},scale={g['web_w']}:{g['web_h']},format=rgba[web];"
        f"[2:v]fps={VIDEO_FPS},scale={g['mob_w']}:{g['mob_h']},format=rgba[mob];"
        f"[3:v]fps={VIDEO_FPS},format=rgba[hdr];"
        f"[bg][web]overlay={g['web_x']}:{g['web_y']}:eof_action=repeat[s1];"
        f"[s1][mob]overlay={g['mob_x']}:{g['mob_y']}:eof_action=repeat[s2];"
        f"[s2][hdr]overlay=0:0:eof_action=repeat,"
        f"fade=t=in:st=0:d=0.30,fade=t=out:st={max(0.0, dur - 0.25):.3f}:d=0.25,"
        f"format=yuv420p,setsar=1[v]"
    )
    _run_ffmpeg([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-loop", "1", "-t", f"{dur:.3f}", "-i", str(cards_dir / "bg_dual_light.png"),
        "-i", str(raw_dir / f"{sid}_web.mp4"),
        "-i", str(raw_dir / f"{sid}_mobile.mp4"),
        "-loop", "1", "-t", f"{dur:.3f}", "-i", str(cards_dir / f"header_{sid}.png"),
        "-filter_complex", vf, "-map", "[v]", "-an", "-t", f"{dur:.3f}", "-r", str(VIDEO_FPS),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", str(out_mp4),
    ])


def compose_final_video(build_dir: Path, output_mp4: Path) -> Path:
    manifest = json.loads((build_dir / "tts_manifest.json").read_text(encoding="utf-8"))
    cards_dir = build_dir / "cards"
    raw_dir = build_dir / "raw"
    seg_dir = build_dir / "segments"
    seg_dir.mkdir(parents=True, exist_ok=True)
    output_mp4.parent.mkdir(parents=True, exist_ok=True)

    video_segments: list[Path] = []
    audio_segments: list[Path] = []
    for scene_meta in manifest["scenes"]:
        sid = scene_meta["id"]
        layout = scene_meta["layout"]
        seg_mp4 = seg_dir / f"{sid}.mp4"
        if layout == "card":
            _render_card_segment(scene_meta, cards_dir, seg_mp4)
        elif layout == "web":
            _render_web_segment(scene_meta, cards_dir, raw_dir, seg_mp4)
        elif layout == "mobile":
            _render_mobile_segment(scene_meta, cards_dir, raw_dir, seg_mp4)
        elif layout == "dual":
            _render_dual_segment(scene_meta, cards_dir, raw_dir, seg_mp4)
        else:
            raise ValueError(f"Unknown layout: {layout}")
        video_segments.append(seg_mp4)
        audio_segments.append(Path(scene_meta["audioPath"]))

    v_list = build_dir / "video_concat.txt"
    v_list.write_text(
        "\n".join(f"file '{p.resolve().as_posix()}'" for p in video_segments) + "\n", encoding="utf-8"
    )
    joined_video = build_dir / "joined_video.mp4"
    _run_ffmpeg([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "concat", "-safe", "0", "-i", str(v_list), "-c", "copy", str(joined_video),
    ])

    a_list = build_dir / "audio_concat.txt"
    a_list.write_text(
        "\n".join(f"file '{p.resolve().as_posix()}'" for p in audio_segments) + "\n", encoding="utf-8"
    )
    joined_voice = build_dir / "joined_voice.wav"
    _run_ffmpeg([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "concat", "-safe", "0", "-i", str(a_list),
        "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", str(joined_voice),
    ])

    total_dur = float(manifest["totalDuration"])
    bgm_wav = build_dir / "bgm.wav"
    _ensure_bgm(bgm_wav, total_dur)

    fade_out_start = max(0.0, total_dur - 3.0)
    filter_complex = (
        "[0:v]ass=subtitles.ass[vout];"
        "[1:a]volume=+5.0dB[voice];"
        f"[2:a]volume=-16dB,afade=t=in:st=0:d=1.5,afade=t=out:st={fade_out_start:.3f}:d=3.0[bgm];"
        "[voice][bgm]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.92:attack=5:release=50[aout]"
    )
    _run_ffmpeg(
        [
            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
            "-i", str(joined_video.resolve()),
            "-i", str(joined_voice.resolve()),
            "-i", str(bgm_wav.resolve()),
            "-filter_complex", filter_complex,
            "-map", "[vout]", "-map", "[aout]",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart",
            "-t", f"{total_dur:.3f}",
            str(output_mp4.resolve()),
        ],
        cwd=build_dir,
    )
    return output_mp4


def generate_qa_report(output_mp4: Path, build_dir: Path, contact_sheet: Path) -> dict:
    """Inspect final MP4 via ffprobe and render a 4x3 QA contact sheet."""
    probe = json.loads(
        subprocess.check_output(
            [
                "ffprobe", "-v", "error",
                "-show_entries", "format=duration,size:stream=codec_type,codec_name,width,height",
                "-of", "json", str(output_mp4),
            ],
            text=True,
        )
    )
    duration = float(probe["format"]["duration"])
    size_bytes = int(probe["format"]["size"])
    streams = probe.get("streams", [])
    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    contact_sheet.parent.mkdir(parents=True, exist_ok=True)
    fps_sample = max(0.02, 12.0 / max(1.0, duration))
    _run_ffmpeg([
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", str(output_mp4),
        "-vf", f"fps={fps_sample:.5f},scale=480:270,tile=4x3",
        "-frames:v", "1", "-q:v", "3", str(contact_sheet),
    ])

    report = {
        "output": str(output_mp4),
        "durationSec": round(duration, 2),
        "under5Min": duration < 300.0,
        "sizeBytes": size_bytes,
        "video": v_stream,
        "audio": a_stream,
        "contactSheet": str(contact_sheet),
    }
    (build_dir / "qa_report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return report
