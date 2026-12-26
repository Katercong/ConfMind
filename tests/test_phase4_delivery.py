"""Phase 4 unit and compliance tests for delivery scripts (public demo, ZIP, DOCX, video)."""

from __future__ import annotations

import wave
import zipfile
from pathlib import Path

from scripts import build_submission_doc, package_source, public_demo
from scripts.demo_video import bgm_gen, script_data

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
