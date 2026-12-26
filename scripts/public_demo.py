"""Launch ConfMind with optional Cloudflare Tunnel HTTPS for live defense demos."""

from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
_TRYCLOUDFLARE_RE = re.compile(
    r"https://[a-z0-9-]+(?:\.[a-z0-9-]+)*\.trycloudflare\.com", re.IGNORECASE
)


def extract_trycloudflare_url(text: str) -> str | None:
    """Extract the first trycloudflare HTTPS URL from cloudflared output."""
    match = _TRYCLOUDFLARE_RE.search(text or "")
    return match.group(0).rstrip("/") if match else None


def find_cloudflared(explicit: str | None = None) -> str | None:
    """Locate cloudflared binary without modifying system configuration."""
    if explicit:
        path = Path(explicit)
        return str(path) if path.is_file() else None
    found = shutil.which("cloudflared")
    if found:
        return found
    for candidate in (
        r"C:\Program Files (x86)\cloudflared\cloudflared.exe",
        r"C:\Program Files\cloudflared\cloudflared.exe",
    ):
        if os.path.exists(candidate):
            return candidate
    return None


def build_defense_guide(
    public_url: str | None,
    local_url: str,
    *,
    organizer_token: str = "ptu-demo-2026",
    db_mode: str = "默认本地库 data/confmind.db",
) -> str:
    """Format judge-friendly startup, token, and miniprogram connection instructions."""
    lines = [
        "=== ConfMind 智会通 · 学术会议会务服务系统 现场演示入口 ===",
        f"数据库模式：{db_mode}",
        f"主办方解锁口令：{organizer_token}",
        f"本机 Web 工作台：{local_url}/",
        f"接口文档（Swagger）：{local_url}/docs",
    ]
    if public_url:
        lines.extend(
            [
                f"公网 HTTPS 地址（供评委浏览器访问）：{public_url}/",
                f"小程序公网联调构建：VITE_API_BASE_URL={public_url} npm --prefix miniprogram run build:mp-weixin",
                "提示：按 Ctrl+C 停止 Cloudflare 穿透与后端服务。",
            ]
        )
    else:
        lines.extend(
            [
                "未检测到 cloudflared，当前仅运行本机地址。",
                "如需公网 HTTPS 临时域名，可先安装：winget install Cloudflare.cloudflared",
                "安装后重新运行：powershell -ExecutionPolicy Bypass -File scripts/start_public_demo.ps1",
            ]
        )
    return "\n".join(lines)


def _wait_health(local_url: str, timeout_sec: float = 20.0) -> bool:
    deadline = time.monotonic() + timeout_sec
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(f"{local_url}/api/v1/health", timeout=1.5) as resp:
                if resp.status == 200:
                    return True
        except (urllib.error.URLError, OSError, TimeoutError):
            time.sleep(0.2)
    return False


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Start ConfMind server with optional Cloudflare Tunnel HTTPS."
    )
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--db-path", default="", help="Override SQLite DB path")
    parser.add_argument(
        "--fresh-demo",
        action="store_true",
        help="Run against a disposable temp DB seeded with PTU-2026 demo data",
    )
    parser.add_argument("--organizer-token", default="", help="Organizer unlock token override")
    parser.add_argument("--cloudflared", default="", help="Explicit path to cloudflared binary")
    parser.add_argument("--no-tunnel", action="store_true", help="Run local server only")
    parser.add_argument("--check-only", action="store_true", help="Inspect environment and exit")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    local_host = "127.0.0.1" if args.host == "0.0.0.0" else args.host
    local_url = f"http://{local_host}:{args.port}"
    token = (
        args.organizer_token.strip()
        or os.getenv("CONFMIND_ORGANIZER_TOKEN", "").strip()
        or "ptu-demo-2026"
    )
    cloudflared = None if args.no_tunnel else find_cloudflared(args.cloudflared or None)
    dist_ok = (ROOT / "frontend" / "dist" / "index.html").is_file()

    if args.check_only:
        db_mode = "临时隔离演示库（退出清理）" if args.fresh_demo else (args.db_path or "默认本地库 data/confmind.db")
        print(build_defense_guide(None, local_url, organizer_token=token, db_mode=db_mode))
        print(f"frontend/dist: {'ready' if dist_ok else 'missing (run: npm --prefix frontend run build)'}")
        print(f"cloudflared: {cloudflared or 'not found'}")
        return 0

    if not dist_ok:
        print(
            "[warn] 未检测到 frontend/dist/index.html，建议先执行 npm --prefix frontend run build。",
            file=sys.stderr,
        )

    temp_dir: tempfile.TemporaryDirectory[str] | None = None
    env = os.environ.copy()
    env["CONFMIND_HOST"] = args.host
    env["CONFMIND_PORT"] = str(args.port)
    env["CONFMIND_ORGANIZER_TOKEN"] = token

    if args.fresh_demo:
        temp_dir = tempfile.TemporaryDirectory(prefix="confmind-live-demo-")
        env["CONFMIND_DB_PATH"] = str(Path(temp_dir.name) / "confmind.db")
        db_mode = "临时隔离演示库（退出自动清理）"
    elif args.db_path:
        env["CONFMIND_DB_PATH"] = str(Path(args.db_path).resolve())
        db_mode = env["CONFMIND_DB_PATH"]
    else:
        db_mode = "默认本地库 data/confmind.db"

    server_proc = subprocess.Popen([sys.executable, "-m", "confmind.cli"], env=env)
    tunnel_proc: subprocess.Popen[str] | None = None
    public_url: str | None = None

    try:
        if not _wait_health(local_url):
            print(f"后端启动超时：{local_url}/api/v1/health 未返回 200", file=sys.stderr)
            return 1

        if cloudflared:
            tunnel_proc = subprocess.Popen(
                [cloudflared, "tunnel", "--url", local_url],
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
            found_event = threading.Event()
            holder: list[str] = []

            def _reader() -> None:
                assert tunnel_proc is not None and tunnel_proc.stdout is not None
                for line in tunnel_proc.stdout:
                    url = extract_trycloudflare_url(line)
                    if url and not holder:
                        holder.append(url)
                        found_event.set()

            reader_thread = threading.Thread(target=_reader, daemon=True)
            reader_thread.start()
            found_event.wait(timeout=20.0)
            public_url = holder[0] if holder else None

        print(
            build_defense_guide(
                public_url,
                local_url,
                organizer_token=token,
                db_mode=db_mode,
            ),
            flush=True,
        )

        while server_proc.poll() is None:
            time.sleep(0.5)
        return server_proc.returncode or 0
    except KeyboardInterrupt:
        print("\n正在停止演示服务与公网穿透...", flush=True)
        return 0
    finally:
        for proc in (tunnel_proc, server_proc):
            if proc is not None and proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()
        if temp_dir is not None:
            temp_dir.cleanup()


if __name__ == "__main__":
    raise SystemExit(main())
