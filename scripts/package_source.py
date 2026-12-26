"""Create and compliance-audit a clean ConfMind competition source ZIP archive."""

from __future__ import annotations

import argparse
import re
import zipfile
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BANNED_SCHOOL_NAME = "\u8386\u7530\u5b66\u9662"

EXCLUDED_DIRS = frozenset(
    {
        ".git",
        ".venv",
        "data",
        "outputs",
        "work",
        "node_modules",
        "__pycache__",
        ".pytest_cache",
        ".ruff_cache",
        ".uv-cache",
    }
)
EXCLUDED_REL_PREFIXES = (
    "frontend/dist/",
    "miniprogram/dist/",
)
EXCLUDED_SUFFIXES = (".db", ".db-wal", ".db-shm", ".log", ".tsbuildinfo", ".key", ".pem", ".pyc")
REQUIRED_FILES = (
    "README.md",
    "pyproject.toml",
    "confmind/api.py",
    "frontend/package.json",
    "miniprogram/package.json",
    "docs/spec-v1.md",
)
TEXT_EXTENSIONS = frozenset(
    {".py", ".ts", ".tsx", ".js", ".mjs", ".vue", ".css", ".html", ".md", ".json", ".toml", ".ps1"}
)
_SECRET_PATTERNS = (
    re.compile(r"sk-[A-Za-z0-9]{20,}"),
    re.compile(r"^\s*CONFMIND_LLM_API_KEY\s*=\s*(?!$)(?!your[-_])\S+", re.MULTILINE),
)


@dataclass(frozen=True)
class AuditReport:
    ok: bool
    file_count: int
    size_bytes: int
    errors: tuple[str, ...]


def should_exclude_rel_path(rel_posix: str) -> bool:
    """Return True if a repository-relative POSIX path must not enter the source ZIP."""
    parts = rel_posix.split("/")
    if any(part in EXCLUDED_DIRS for part in parts[:-1]):
        return True
    name = parts[-1]
    if name in EXCLUDED_DIRS:
        return True
    if rel_posix.startswith(EXCLUDED_REL_PREFIXES):
        return True
    if name == ".env" or (name.startswith(".env.") and name != ".env.example"):
        return True
    if name.lower().endswith(EXCLUDED_SUFFIXES):
        return True
    return "报名表" in name


def create_clean_source_zip(
    output_zip: Path,
    *,
    repo_root: Path = ROOT,
    bundle_folder: str | None = None,
) -> Path:
    """Archive clean project source files into output_zip."""
    output_zip.parent.mkdir(parents=True, exist_ok=True)
    top_dir = bundle_folder or output_zip.stem

    with zipfile.ZipFile(output_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in sorted(repo_root.rglob("*")):
            if not file_path.is_file():
                continue
            rel_posix = file_path.relative_to(repo_root).as_posix()
            if should_exclude_rel_path(rel_posix):
                continue
            arcname = f"{top_dir}/{rel_posix}"
            zf.write(file_path, arcname=arcname)
    return output_zip


def audit_source_zip(zip_path: Path) -> AuditReport:
    """Verify required files, absence of forbidden paths/secrets, and school-name compliance."""
    errors: list[str] = []
    if not zip_path.is_file():
        return AuditReport(ok=False, file_count=0, size_bytes=0, errors=(f"ZIP not found: {zip_path}",))

    with zipfile.ZipFile(zip_path, "r") as zf:
        names = [info.filename for info in zf.infolist() if not info.is_dir()]
        stripped = [name.split("/", 1)[1] if "/" in name else name for name in names]
        stripped_set = set(stripped)

        for req in REQUIRED_FILES:
            if req not in stripped_set:
                errors.append(f"缺少必要文件：{req}")

        for rel in stripped:
            if should_exclude_rel_path(rel):
                errors.append(f"发现应排除路径：{rel}")

            if rel in {"docs/competition-requirements.md", "AGENTS.md"}:
                continue
            suffix = Path(rel).suffix.lower()
            if suffix not in TEXT_EXTENSIONS:
                continue

            full_name = next((n for n in names if (n.split("/", 1)[1] if "/" in n else n) == rel), "")
            if not full_name:
                continue
            text = zf.read(full_name).decode("utf-8", errors="ignore")
            if BANNED_SCHOOL_NAME in text:
                errors.append(f"发现禁用中文校名：{rel}")
            for pat in _SECRET_PATTERNS:
                if pat.search(text):
                    errors.append(f"疑似密钥泄露：{rel}")

    return AuditReport(
        ok=not errors,
        file_count=len(names),
        size_bytes=zip_path.stat().st_size,
        errors=tuple(errors),
    )


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Package and audit clean ConfMind source ZIP.")
    parser.add_argument("--class-name", default="班级")
    parser.add_argument("--leader-name", default="队长姓名")
    parser.add_argument("--project-name", default="智会通ConfMind")
    parser.add_argument("--out-dir", default="")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    stem = f"{args.class_name}-{args.leader_name}-{args.project_name}"
    out_dir = Path(args.out_dir).resolve() if args.out_dir else (ROOT / "outputs" / "submission" / stem)
    zip_path = out_dir / f"{stem}-源码.zip"

    create_clean_source_zip(zip_path, repo_root=ROOT, bundle_folder=stem)
    report = audit_source_zip(zip_path)
    print(f"ZIP: {zip_path} ({report.file_count} files, {report.size_bytes:,} bytes)")
    if not report.ok:
        for err in report.errors:
            print(f"[FAIL] {err}")
        return 1
    print("[PASS] 源码包完整性、隐私排除与 PTU 校名合规审计全部通过。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
