"""TTS narration synthesis, exact duration manifest, SRT and styled ASS subtitle generation."""

from __future__ import annotations

import argparse
import json
import os
import random
import subprocess
import time
from pathlib import Path

from scripts.demo_video.script_data import (
    DEFAULT_TTS_RATE,
    DEFAULT_TTS_VOICE,
    SCENES,
    VIDEO_HEIGHT,
    VIDEO_WIDTH,
    prepare_tts_text,
)

AUDIO_SAMPLE_RATE = 48000
MAX_SUB_LINE_CHARS = 26


def probe_duration(media_path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(media_path),
        ],
        text=True,
    ).strip()
    return float(out)


def _synthesize_edge_tts(
    text: str,
    out_mp3: Path,
    voice: str,
    rate: str,
    *,
    max_attempts: int = 5,
) -> bool:
    cmd = [
        "uvx",
        "--from",
        "edge-tts",
        "edge-tts",
        "--voice",
        voice,
        f"--rate={rate}",
        "--text",
        text,
        "--write-media",
        str(out_mp3),
    ]
    backoff_schedule = (1.5, 3.0, 5.0, 8.0)
    for attempt in range(max_attempts):
        try:
            res = subprocess.run(
                cmd,
                check=False,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=60,
            )
            if res.returncode == 0 and out_mp3.is_file() and out_mp3.stat().st_size > 1000:
                return True
        except (subprocess.SubprocessError, OSError):
            pass

        out_mp3.unlink(missing_ok=True)
        if attempt < max_attempts - 1:
            base_delay = backoff_schedule[min(attempt, len(backoff_schedule) - 1)]
            time.sleep(base_delay + random.uniform(0.0, 0.5))
    return False


def _synthesize_sapi_fallback(text: str, out_wav: Path) -> None:
    safe_text = text.replace("'", "''")
    safe_out = str(out_wav).replace("'", "''")
    ps_script = (
        "Add-Type -AssemblyName System.Speech; "
        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
        "$zh = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like 'zh*' } | Select-Object -First 1; "
        "if ($zh) { $s.SelectVoice($zh.VoiceInfo.Name) }; "
        "$s.Rate = 1; "
        f"$s.SetOutputToWaveFile('{safe_out}'); "
        f"$s.Speak('{safe_text}'); "
        "$s.Dispose()"
    )
    subprocess.run(
        ["powershell", "-NoProfile", "-Command", ps_script],
        check=True,
        timeout=60,
    )


def _normalize_to_wav(src: Path, dst_wav: Path, pad_after: float) -> None:
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(src),
            "-af",
            f"apad=pad_dur={pad_after:.3f}",
            "-ar",
            str(AUDIO_SAMPLE_RATE),
            "-ac",
            "2",
            "-c:a",
            "pcm_s16le",
            str(dst_wav),
        ],
        check=True,
    )


def _wrap_subtitle_line(text: str, limit: int = MAX_SUB_LINE_CHARS) -> str:
    cleaned = text.strip()
    if len(cleaned) <= limit:
        return cleaned
    # Split nicely near midpoint on punctuation or char boundary
    mid = len(cleaned) // 2
    for offset in range(min(10, mid)):
        for pos in (mid + offset, mid - offset):
            if 0 < pos < len(cleaned) and cleaned[pos - 1] in "，。；、！？： ":
                return cleaned[:pos].strip() + "\n" + cleaned[pos:].strip()
    return cleaned[:limit] + "\n" + cleaned[limit:]


def _fmt_srt_ts(sec: float) -> str:
    ms = max(0, round(sec * 1000))
    h, rem = divmod(ms, 3_600_000)
    m, rem = divmod(rem, 60_000)
    s, ms = divmod(rem, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def _fmt_ass_ts(sec: float) -> str:
    cs = max(0, round(sec * 100))
    h, rem = divmod(cs, 360_000)
    m, rem = divmod(rem, 6000)
    s, cs = divmod(rem, 100)
    return f"{h:d}:{m:02d}:{s:02d}.{cs:02d}"


def _load_existing_beats(manifest_path: Path) -> dict[tuple[str, int], dict]:
    if not manifest_path.is_file():
        return {}
    try:
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    existing: dict[tuple[str, int], dict] = {}
    for scene in data.get("scenes", []):
        scene_id = scene.get("id")
        if not scene_id:
            continue
        for beat in scene.get("beats", []):
            idx = beat.get("index")
            if isinstance(idx, int):
                existing[(scene_id, idx)] = beat
    return existing


def _is_cached_beat_valid(
    *,
    force: bool,
    target_engine: str,
    target_voice: str,
    final_wav: Path,
    raw_mp3: Path,
    raw_wav: Path,
    prev_beat: dict | None,
    expected_text: str | None = None,
    expected_rate: str | None = None,
) -> bool:
    if force or not final_wav.is_file() or final_wav.stat().st_size <= 0:
        return False
    if prev_beat is not None:
        prev_engine = prev_beat.get("engine")
        if prev_engine and prev_engine != target_engine:
            return False
        prev_voice = prev_beat.get("voice")
        if prev_voice and prev_voice != target_voice:
            return False
        if expected_text is not None and prev_beat.get("text") and prev_beat.get("text") != expected_text:
            return False
        if expected_rate is not None and prev_beat.get("rate") and prev_beat.get("rate") != expected_rate:
            return False
    if target_engine == "edge-tts":
        if raw_wav.is_file():
            return False
        return raw_mp3.is_file() and raw_mp3.stat().st_size > 1000
    return raw_wav.is_file() and raw_wav.stat().st_size > 0


def generate_all_tts(
    build_dir: Path,
    srt_path: Path,
    *,
    voice: str = DEFAULT_TTS_VOICE,
    rate: str = DEFAULT_TTS_RATE,
    force: bool = False,
) -> dict:
    """Synthesize all scene narrations and write manifest, SRT, and ASS files."""
    tts_dir = build_dir / "tts"
    tts_dir.mkdir(parents=True, exist_ok=True)
    srt_path.parent.mkdir(parents=True, exist_ok=True)

    target_engine = "sapi" if os.getenv("CONFMIND_FORCE_SAPI", "") == "1" else "edge-tts"
    target_voice = "Windows SAPI zh-CN" if target_engine == "sapi" else voice
    manifest_path = build_dir / "tts_manifest.json"
    existing_beats = _load_existing_beats(manifest_path)

    global_t = 0.0
    scenes_meta: list[dict] = []
    cues: list[tuple[float, float, str]] = []

    for scene in SCENES:
        scene_wavs: list[Path] = []
        beats_meta: list[dict] = []
        local_t = 0.0

        for idx, beat in enumerate(scene.beats):
            raw_mp3 = tts_dir / f"{scene.id}_b{idx}.mp3"
            raw_wav = tts_dir / f"{scene.id}_b{idx}_raw.wav"
            final_wav = tts_dir / f"{scene.id}_b{idx}.wav"
            prev_beat = existing_beats.get((scene.id, idx))

            if not _is_cached_beat_valid(
                force=force,
                target_engine=target_engine,
                target_voice=target_voice,
                final_wav=final_wav,
                raw_mp3=raw_mp3,
                raw_wav=raw_wav,
                prev_beat=prev_beat,
                expected_text=beat.text,
                expected_rate=rate,
            ):
                spoken = prepare_tts_text(beat.text)
                if target_engine == "edge-tts":
                    raw_wav.unlink(missing_ok=True)
                    final_wav.unlink(missing_ok=True)
                    if not _synthesize_edge_tts(spoken, raw_mp3, voice, rate):
                        raise RuntimeError(
                            f"edge-tts synthesis failed for {scene.id} beat {idx} after retries; "
                            "refusing to fall back to Windows SAPI mid-video. "
                            "Set CONFMIND_FORCE_SAPI=1 only if you intentionally want SAPI for all beats."
                        )
                    _normalize_to_wav(raw_mp3, final_wav, beat.pause_after)
                else:
                    raw_mp3.unlink(missing_ok=True)
                    final_wav.unlink(missing_ok=True)
                    _synthesize_sapi_fallback(spoken, raw_wav)
                    _normalize_to_wav(raw_wav, final_wav, beat.pause_after)

            dur = probe_duration(final_wav)
            scene_wavs.append(final_wav)
            speak_end = max(local_t + 0.3, local_t + dur - beat.pause_after)
            beats_meta.append(
                {
                    "index": idx,
                    "text": beat.text,
                    "engine": target_engine,
                    "voice": target_voice,
                    "rate": rate,
                    "pauseAfter": beat.pause_after,
                    "localStart": round(local_t, 3),
                    "localEnd": round(speak_end, 3),
                    "duration": round(dur, 3),
                }
            )
            cues.append((global_t + local_t, global_t + speak_end, beat.text))
            local_t += dur

        concat_txt = tts_dir / f"{scene.id}_concat.txt"
        concat_txt.write_text(
            "\n".join(f"file '{p.resolve().as_posix()}'" for p in scene_wavs) + "\n",
            encoding="utf-8",
        )
        scene_audio = tts_dir / f"{scene.id}.wav"
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                str(concat_txt),
                "-ar",
                str(AUDIO_SAMPLE_RATE),
                "-ac",
                "2",
                "-c:a",
                "pcm_s16le",
                str(scene_audio),
            ],
            check=True,
        )
        scene_dur = probe_duration(scene_audio)
        scenes_meta.append(
            {
                "id": scene.id,
                "layout": scene.layout,
                "chapterTag": scene.chapter_tag,
                "title": scene.title,
                "subtitle": scene.subtitle,
                "start": round(global_t, 3),
                "duration": round(scene_dur, 3),
                "audioPath": str(scene_audio),
                "beats": beats_meta,
            }
        )
        global_t += scene_dur

    # Write SRT
    srt_lines = [
        f"{i}\n{_fmt_srt_ts(s)} --> {_fmt_srt_ts(e)}\n{_wrap_subtitle_line(t)}\n"
        for i, (s, e, t) in enumerate(cues, start=1)
    ]
    srt_path.write_text("\n".join(srt_lines), encoding="utf-8")

    # Write ASS styled subtitles
    ass_header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {VIDEO_WIDTH}
PlayResY: {VIDEO_HEIGHT}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Microsoft YaHei,34,&H00FFFFFF,&H000000FF,&H001B1815,&HAA181512,1,0,0,0,100,100,1,0,3,2,0,2,80,80,20,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    ass_events = []
    for s, e, t in cues:
        wrapped = _wrap_subtitle_line(t, 28).replace("\n", r"\N")
        ass_events.append(f"Dialogue: 0,{_fmt_ass_ts(s)},{_fmt_ass_ts(e)},Default,,0,0,0,,{wrapped}")
    ass_path = build_dir / "subtitles.ass"
    ass_path.write_text(ass_header + "\n".join(ass_events) + "\n", encoding="utf-8")

    manifest = {
        "totalDuration": round(global_t, 3),
        "cueCount": len(cues),
        "engine": target_engine,
        "voice": target_voice,
        "scenes": scenes_meta,
    }
    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return manifest


def main(argv: list[str] | None = None) -> int:
    repo_root = Path(__file__).resolve().parents[2]
    parser = argparse.ArgumentParser(description="Synthesize ConfMind demo video TTS narration.")
    parser.add_argument(
        "--build-dir",
        type=Path,
        default=repo_root / "work" / "demo_video_build",
    )
    parser.add_argument(
        "--srt-path",
        type=Path,
        default=repo_root / "outputs" / "demo-video" / "subtitles" / "ConfMind-Demo.srt",
    )
    parser.add_argument("--voice", default=DEFAULT_TTS_VOICE)
    parser.add_argument("--rate", default=DEFAULT_TTS_RATE)
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args(argv)

    manifest = generate_all_tts(
        args.build_dir,
        args.srt_path,
        voice=args.voice,
        rate=args.rate,
        force=args.force,
    )
    print(
        f"TTS generated: total={manifest['totalDuration']:.2f}s, "
        f"cues={manifest['cueCount']}, engine={manifest['engine']}, voice={manifest['voice']}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
