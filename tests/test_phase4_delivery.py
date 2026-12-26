"""Phase 4 unit and compliance tests for delivery scripts (public demo, ZIP, DOCX, video)."""

from __future__ import annotations

import json
import subprocess
import wave
import zipfile
from pathlib import Path

import pytest

from scripts import build_submission_doc, cdp_client, package_source, public_demo
from scripts.demo_video import bgm_gen, compose, script_data, tts_gen

REPO_ROOT = Path(__file__).resolve().parents[1]
BANNED_SCHOOL_NAME = "\u8386\u7530\u5b66\u9662"
LEGACY_BRAND = "Campus" + "Mind"


def test_public_demo_helpers_and_check_only(capsys) -> None:
    sample = "INF + https://swift-academy-demo.trycloudflare.com | ready"
    assert public_demo.extract_trycloudflare_url(sample) == "https://swift-academy-demo.trycloudflare.com"
    assert public_demo.extract_trycloudflare_url("no tunnel url here") is None

    guide = public_demo.build_defense_guide(
        "https://swift-academy-demo.trycloudflare.com",
        "http://127.0.0.1:8000",
        organizer_token="ptu-demo-2026",
    )
    assert "ConfMind" in guide
    assert "https://swift-academy-demo.trycloudflare.com/" in guide
    assert "ptu-demo-2026" in guide
    assert BANNED_SCHOOL_NAME not in guide

    rc = public_demo.main(["--check-only", "--fresh-demo"])
    assert rc == 0
    out = capsys.readouterr().out
    assert "frontend/dist:" in out
    assert "cloudflared:" in out


def test_package_source_exclusions_and_audit(tmp_path: Path) -> None:
    # Build synthetic clean repo
    fake_repo = tmp_path / "repo"
    (fake_repo / "confmind").mkdir(parents=True)
    (fake_repo / "frontend").mkdir()
    (fake_repo / "miniprogram").mkdir()
    (fake_repo / "docs").mkdir()
    (fake_repo / "data").mkdir()
    (fake_repo / "outputs").mkdir()
    (fake_repo / "frontend" / "dist").mkdir(parents=True)

    for rel in (
        "README.md",
        "pyproject.toml",
        "confmind/api.py",
        "frontend/package.json",
        "miniprogram/package.json",
        "docs/spec-v1.md",
        ".env.example",
    ):
        (fake_repo / rel).write_text("PTU-2026 CONFMIND_LLM_API_KEY=\n", encoding="utf-8")

    # Forbidden files that must be excluded
    (fake_repo / ".env").write_text("CONFMIND_LLM_API_KEY=secret123\n", encoding="utf-8")
    (fake_repo / "data" / "confmind.db").write_bytes(b"sqlite")
    (fake_repo / "outputs" / "artifact.zip").write_bytes(b"zip")
    (fake_repo / "frontend" / "dist" / "index.html").write_text("built", encoding="utf-8")
    (fake_repo / "附件1-参赛报名表.docx").write_bytes(b"private")

    out_zip = tmp_path / "bundle.zip"
    package_source.create_clean_source_zip(out_zip, repo_root=fake_repo, bundle_folder="clean-bundle")
    report = package_source.audit_source_zip(out_zip)
    assert report.ok, f"Expected clean ZIP to pass, got errors: {report.errors}"
    assert report.file_count == 7

    # Audit must fail on banned school name or leaked .env
    bad_zip = tmp_path / "bad.zip"
    with zipfile.ZipFile(bad_zip, "w") as zf:
        for req in package_source.REQUIRED_FILES:
            zf.writestr(f"bad/{req}", f"contains {BANNED_SCHOOL_NAME}\n" if req == "README.md" else "ok")
        fake_secret = "sk-" + "12345" * 5
        zf.writestr("bad/.env", f"CONFMIND_LLM_API_KEY={fake_secret}\n")
    bad_report = package_source.audit_source_zip(bad_zip)
    assert not bad_report.ok
    assert any("禁用中文校名" in e for e in bad_report.errors)
    assert any("应排除路径" in e for e in bad_report.errors)


def test_build_submission_docx_structure_and_compliance(tmp_path: Path) -> None:
    meta = build_submission_doc.DocMeta(
        class_name="测试班",
        leader_name="测试队长",
        project_name="智会通ConfMind",
    )
    docx_path = tmp_path / "submission.docx"
    build_submission_doc.build_submission_docx(meta, docx_path, assets=None)
    assert docx_path.is_file()

    with zipfile.ZipFile(docx_path, "r") as zf:
        names = set(zf.namelist())
        assert "word/document.xml" in names
        assert "[Content_Types].xml" in names
        doc_xml = zf.read("word/document.xml").decode("utf-8")

    for chapter in (
        "一、选题背景与主题契合度",
        "二、系统架构与核心功能结构",
        "三、技术栈与关键工程实现",
        "四、运行、构建与现场部署步骤",
        "五、外部开源框架、组件与素材来源及许可方式",
        "六、已知不足与改进方向",
    ):
        assert chapter in doc_xml
    assert "PTU-2026" in doc_xml
    assert BANNED_SCHOOL_NAME not in doc_xml
    assert LEGACY_BRAND.lower() not in doc_xml.lower()


def test_demo_video_storyboard_and_bgm(tmp_path: Path) -> None:
    assert script_data.validate_storyboard() == []
    wav_path = tmp_path / "test_bgm.wav"
    bgm_gen.generate_ambient_bgm(wav_path, 1.0)
    with wave.open(str(wav_path), "rb") as wf:
        assert wf.getnchannels() == 2
        assert wf.getframerate() == 48000
        assert wf.getnframes() == 48000


def test_scripts_compliance_no_banned_name_or_legacy_brand() -> None:
    scripts_dir = REPO_ROOT / "scripts"
    for path in sorted(scripts_dir.rglob("*")):
        if not path.is_file() or path.suffix not in {".py", ".ps1"}:
            continue
        text = path.read_text(encoding="utf-8")
        assert BANNED_SCHOOL_NAME not in text, f"Banned school name in {path}"
        assert LEGACY_BRAND not in text, f"Legacy brand in {path}"


def _write_dummy_wav(path: Path, duration_sec: float = 0.5) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    frames = int(tts_gen.AUDIO_SAMPLE_RATE * duration_sec)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(tts_gen.AUDIO_SAMPLE_RATE)
        wf.writeframes(b"\x00\x00\x00\x00" * frames)


def test_tts_edge_retry_succeeds_after_transient_failure(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    out_mp3 = tmp_path / "beat.mp3"
    attempts = {"count": 0}
    sleeps: list[float] = []

    def fake_run(*args, **kwargs):
        attempts["count"] += 1
        if attempts["count"] < 3:
            out_mp3.write_bytes(b"")  # 0-byte file on failed attempt
            return subprocess.CompletedProcess(args[0], 1, "", "transient network error")
        out_mp3.write_bytes(b"ID3" + b"\x11" * 2048)
        return subprocess.CompletedProcess(args[0], 0, "", "")

    monkeypatch.setattr(tts_gen.subprocess, "run", fake_run)
    monkeypatch.setattr(tts_gen.time, "sleep", lambda sec: sleeps.append(sec))

    assert tts_gen._synthesize_edge_tts("测试语音", out_mp3, "zh-CN-XiaoxiaoNeural", "+6%")
    assert attempts["count"] == 3
    assert len(sleeps) == 2
    assert out_mp3.is_file() and out_mp3.stat().st_size > 1000


def test_tts_persistent_edge_failure_raises_without_sapi_fallback(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("CONFMIND_FORCE_SAPI", raising=False)
    monkeypatch.setattr(
        tts_gen,
        "SCENES",
        [
            script_data.SceneSpec(
                id="01_test",
                layout="card",
                chapter_tag="test",
                title="test",
                subtitle="test",
                beats=[script_data.Beat(text="第一句。", pause_after=0.3)],
            )
        ],
    )
    monkeypatch.setattr(tts_gen, "_synthesize_edge_tts", lambda *args, **kwargs: False)

    sapi_called = {"value": False}

    def fail_if_sapi(*args, **kwargs):
        sapi_called["value"] = True
        raise AssertionError("SAPI fallback must not be called")

    monkeypatch.setattr(tts_gen, "_synthesize_sapi_fallback", fail_if_sapi)

    with pytest.raises(RuntimeError, match="edge-tts synthesis failed"):
        tts_gen.generate_all_tts(tmp_path / "build", tmp_path / "out.srt")
    assert not sapi_called["value"]


def test_tts_invalidates_stale_sapi_beats_in_edge_mode(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("CONFMIND_FORCE_SAPI", raising=False)
    monkeypatch.setattr(
        tts_gen,
        "SCENES",
        [
            script_data.SceneSpec(
                id="01_test",
                layout="card",
                chapter_tag="test",
                title="test",
                subtitle="test",
                beats=[
                    script_data.Beat(text="保留的有效片段。", pause_after=0.3),
                    script_data.Beat(text="陈旧的 SAPI 片段。", pause_after=0.3),
                ],
            )
        ],
    )

    build_dir = tmp_path / "build"
    tts_dir = build_dir / "tts"
    tts_dir.mkdir(parents=True, exist_ok=True)

    # Beat 0: valid cached edge-tts beat
    (tts_dir / "01_test_b0.mp3").write_bytes(b"ID3" + b"\x11" * 2048)
    _write_dummy_wav(tts_dir / "01_test_b0.wav", 1.0)

    # Beat 1: stale SAPI beat (has _raw.wav + manifest engine == sapi)
    _write_dummy_wav(tts_dir / "01_test_b1_raw.wav", 1.0)
    _write_dummy_wav(tts_dir / "01_test_b1.wav", 1.0)

    (build_dir / "tts_manifest.json").write_text(
        json.dumps(
            {
                "scenes": [
                    {
                        "id": "01_test",
                        "beats": [
                            {
                                "index": 0,
                                "engine": "edge-tts",
                                "voice": script_data.DEFAULT_TTS_VOICE,
                            },
                            {
                                "index": 1,
                                "engine": "sapi",
                                "voice": "Windows SAPI zh-CN",
                            },
                        ],
                    }
                ]
            }
        ),
        encoding="utf-8",
    )

    synthesized: list[str] = []

    def fake_edge(text: str, out_mp3: Path, voice: str, rate: str) -> bool:
        synthesized.append(out_mp3.name)
        out_mp3.write_bytes(b"ID3" + b"\x22" * 2048)
        return True

    def fake_norm(src: Path, dst_wav: Path, pad_after: float) -> None:
        _write_dummy_wav(dst_wav, 1.2)

    def fake_concat(cmd, **kwargs):
        out_scene = Path(cmd[-1])
        _write_dummy_wav(out_scene, 2.2)
        return subprocess.CompletedProcess(cmd, 0, "", "")

    monkeypatch.setattr(tts_gen, "_synthesize_edge_tts", fake_edge)
    monkeypatch.setattr(tts_gen, "_normalize_to_wav", fake_norm)
    monkeypatch.setattr(tts_gen, "probe_duration", lambda p: 1.2)
    monkeypatch.setattr(tts_gen.subprocess, "run", fake_concat)

    manifest = tts_gen.generate_all_tts(build_dir, tmp_path / "out.srt")
    assert synthesized == ["01_test_b1.mp3"]
    assert not (tts_dir / "01_test_b1_raw.wav").exists()
    assert manifest["engine"] == "edge-tts"
    assert manifest["voice"] == script_data.DEFAULT_TTS_VOICE
    assert [b["engine"] for b in manifest["scenes"][0]["beats"]] == ["edge-tts", "edge-tts"]
    assert [b["voice"] for b in manifest["scenes"][0]["beats"]] == [
        script_data.DEFAULT_TTS_VOICE,
        script_data.DEFAULT_TTS_VOICE,
    ]


def test_cdp_client_exposes_selector_and_wait_helpers() -> None:
    assert callable(getattr(cdp_client.ChromeCdpSession, "move_click_selector", None))
    assert callable(getattr(cdp_client.ChromeCdpSession, "wait_for_js", None))
    assert callable(getattr(cdp_client.ChromeCdpSession, "set_file_input_files", None))


def test_capture_uses_v1_organizer_token_and_web_v2_selectors() -> None:
    capture_src = (REPO_ROOT / "scripts" / "demo_video" / "capture.py").read_text(encoding="utf-8")
    assert "confmind_organizer_token_v1" in capture_src
    assert "'confmind_organizer_token'" not in capture_src
    for selector in (
        '[data-testid="theme-palette-btn"]',
        '[data-testid="theme-option-{theme_id}"]',
        '[data-testid="bento-card-agenda"]',
        '[data-testid="bento-card-checkin"]',
        '[data-testid="nav-tab-agenda"]',
        '[data-testid="nav-tab-registrations"]',
        '[data-testid="nav-tab-materials"]',
        '[data-testid="open-muse-btn"]',
    ):
        assert selector in capture_src, f"Missing expected Web v2 selector: {selector}"


def test_demo_video_storyboard_plain_language_and_layouts() -> None:
    assert script_data.DEFAULT_TTS_RATE == "+2%"
    assert "mobile" in script_data.LAYOUT_GEOMETRY
    assert any(s.layout == "mobile" for s in script_data.SCENES)
    assert any(s.layout == "dual" for s in script_data.SCENES)

    banned_jargon = (
        "幂等",
        "SQLite",
        "WAL",
        "409",
        "UTF-8",
        "BOM",
        "外键",
        "载荷",
        "原子操作",
        "Ctrl+K",
        "白底静区",
        "纯 JS",
        "Canvas",
    )
    for scene in script_data.SCENES:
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
        for term in banned_jargon:
            assert term not in joined, f"Jargon term '{term}' found in scene {scene.id}"


def test_tts_invalidates_changed_text_or_rate(tmp_path: Path) -> None:
    mp3 = tmp_path / "b0.mp3"
    wav = tmp_path / "b0.wav"
    raw_wav = tmp_path / "b0_raw.wav"
    mp3.write_bytes(b"ID3" + b"\x11" * 2048)
    _write_dummy_wav(wav, 1.0)
    prev = {
        "index": 0,
        "engine": "edge-tts",
        "voice": script_data.DEFAULT_TTS_VOICE,
        "text": "旧解说文案。",
        "rate": "+8%",
    }
    assert tts_gen._is_cached_beat_valid(
        force=False,
        target_engine="edge-tts",
        target_voice=script_data.DEFAULT_TTS_VOICE,
        final_wav=wav,
        raw_mp3=mp3,
        raw_wav=raw_wav,
        prev_beat=prev,
        expected_text="旧解说文案。",
        expected_rate="+8%",
    )
    assert not tts_gen._is_cached_beat_valid(
        force=False,
        target_engine="edge-tts",
        target_voice=script_data.DEFAULT_TTS_VOICE,
        final_wav=wav,
        raw_mp3=mp3,
        raw_wav=raw_wav,
        prev_beat=prev,
        expected_text="新解说文案。",
        expected_rate="+8%",
    )
    assert not tts_gen._is_cached_beat_valid(
        force=False,
        target_engine="edge-tts",
        target_voice=script_data.DEFAULT_TTS_VOICE,
        final_wav=wav,
        raw_mp3=mp3,
        raw_wav=raw_wav,
        prev_beat=prev,
        expected_text="旧解说文案。",
        expected_rate="+2%",
    )


def test_compose_regenerates_stale_short_bgm(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    bgm_wav = tmp_path / "bgm.wav"
    _write_dummy_wav(bgm_wav, 2.0)
    generated: list[float] = []

    def fake_gen(out_path: Path, duration_sec: float) -> Path:
        generated.append(duration_sec)
        _write_dummy_wav(out_path, duration_sec)
        return out_path

    monkeypatch.setattr(compose, "generate_ambient_bgm", fake_gen)
    monkeypatch.setattr(compose, "probe_duration", lambda p: 2.0)

    compose._ensure_bgm(bgm_wav, total_dur=10.0)
    assert generated == [11.5]

    generated.clear()
    monkeypatch.setattr(compose, "probe_duration", lambda p: 15.0)
    compose._ensure_bgm(bgm_wav, total_dur=10.0)
    assert generated == []
