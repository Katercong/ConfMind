"""Generate royalty-free gentle Chinese pentatonic ambient BGM WAV using Python stdlib."""

from __future__ import annotations

import math
import struct
import wave
from pathlib import Path

SAMPLE_RATE = 48000

_CHORDS_HZ: tuple[tuple[float, ...], ...] = (
    (130.81, 196.00, 261.63, 329.63),  # C
    (110.00, 164.81, 220.00, 261.63),  # Am
    (146.83, 220.00, 293.66, 392.00),  # Dm sus
    (196.00, 246.94, 293.66, 392.00),  # G
)

_PLUCK_NOTES_HZ: tuple[tuple[int, float], ...] = (
    (0, 523.25),
    (2, 587.33),
    (4, 659.25),
    (6, 587.33),
    (8, 523.25),
    (10, 440.00),
    (12, 392.00),
    (14, 440.00),
)


def generate_ambient_bgm(
    output_path: str | Path,
    duration_sec: float,
    *,
    sample_rate: int = SAMPLE_RATE,
    seed_fade_in: float = 2.0,
    seed_fade_out: float = 3.0,
) -> Path:
    """Write a soft stereo 16-bit PCM WAV ambient track of exact duration."""
    if duration_sec <= 0:
        raise ValueError("duration_sec must be positive")
    out = Path(output_path)
    out.parent.mkdir(parents=True, exist_ok=True)

    total_frames = round(duration_sec * sample_rate)
    chord_len = 8.0
    lp_l = 0.0
    lp_r = 0.0
    alpha = 0.14
    two_pi = 2.0 * math.pi

    with wave.open(str(out), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)

        chunk_size = 4096
        buf = bytearray()
        for start in range(0, total_frames, chunk_size):
            end = min(total_frames, start + chunk_size)
            buf.clear()
            for i in range(start, end):
                t = i / sample_rate
                env = 1.0
                if t < seed_fade_in:
                    env = t / max(0.001, seed_fade_in)
                elif t > duration_sec - seed_fade_out:
                    env = max(0.0, (duration_sec - t) / max(0.001, seed_fade_out))
                env = env * env * (3.0 - 2.0 * env)

                chord_idx = int(t // chord_len) % len(_CHORDS_HZ)
                chord_t = t % chord_len
                c_env = math.sin(math.pi * chord_t / chord_len) ** 0.55
                pad_l = 0.0
                pad_r = 0.0
                for j, freq in enumerate(_CHORDS_HZ[chord_idx]):
                    detune = 0.25 if (j % 2 == 0) else -0.25
                    s_l = math.sin(two_pi * (freq + detune) * t) + 0.2 * math.sin(two_pi * freq * 2.0 * t)
                    s_r = math.sin(two_pi * (freq - detune) * t) + 0.2 * math.sin(two_pi * freq * 2.0 * t)
                    pan = 0.35 + 0.1 * j
                    pad_l += s_l * (1.0 - pan) * 0.12
                    pad_r += s_r * pan * 0.12
                pad_l *= c_env
                pad_r *= c_env

                pluck = 0.0
                bar_pos = t % 16.0
                for beat_sec, freq in _PLUCK_NOTES_HZ:
                    dt = bar_pos - beat_sec
                    if 0.0 <= dt < 2.2:
                        p_env = math.exp(-dt * 2.4) * min(1.0, dt * 80.0)
                        pluck += (math.sin(two_pi * freq * dt) + 0.25 * math.sin(two_pi * freq * 2.0 * dt)) * p_env * 0.08

                raw_l = (pad_l + pluck * 0.9) * env
                raw_r = (pad_r + pluck * 1.1) * env
                lp_l += alpha * (raw_l - lp_l)
                lp_r += alpha * (raw_r - lp_r)
                sl = max(-32767, min(32767, int(lp_l * 32767)))
                sr = max(-32767, min(32767, int(lp_r * 32767)))
                buf.extend(struct.pack("<hh", sl, sr))
            wf.writeframes(buf)
    return out
