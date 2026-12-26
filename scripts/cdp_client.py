"""Pure-stdlib headless Chrome/Edge CDP client and isolated ConfMind server helper."""

from __future__ import annotations

import base64
import contextlib
import functools
import hashlib
import http.server
import json
import os
import shutil
import socket
import struct
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
from collections.abc import Iterator
from pathlib import Path
from typing import Any, Self

import uvicorn

from confmind import db
from confmind import schemas as m
from confmind.api import create_app

CHROME_CANDIDATES = (
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
)

_WS_MAGIC = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"


def find_browser(explicit: str | None = None) -> str | None:
    """Locate a local Chrome/Chromium/Edge binary."""
    if explicit:
        path = Path(explicit)
        return str(path) if path.is_file() else None
    for candidate in CHROME_CANDIDATES:
        if os.path.exists(candidate):
            return candidate
    for name in ("chrome", "chromium", "msedge"):
        found = shutil.which(name)
        if found:
            return found
    return None


def find_free_port(preferred: int = 0) -> int:
    """Return an available TCP port on 127.0.0.1."""
    if preferred:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            try:
                sock.bind(("127.0.0.1", preferred))
                return preferred
            except OSError:
                pass
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _recv_exact(sock: socket.socket, n: int) -> bytes:
    buf = bytearray()
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("WebSocket closed unexpectedly")
        buf.extend(chunk)
    return bytes(buf)


class _SimpleWebSocket:
    """Minimal RFC6455 client over plain TCP for loopback Chrome DevTools Protocol."""

    def __init__(self, ws_url: str, timeout: float = 30.0) -> None:
        if not ws_url.startswith("ws://"):
            raise ValueError(f"Only ws:// loopback URLs are supported, got: {ws_url}")
        rest = ws_url[len("ws://") :]
        if "/" in rest:
            hostport, path = rest.split("/", 1)
            path = "/" + path
        else:
            hostport, path = rest, "/"
        host, port_str = hostport.rsplit(":", 1)
        port = int(port_str)

        self._sock = socket.create_connection((host, port), timeout=timeout)
        self._sock.settimeout(timeout)
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        expected_accept = base64.b64encode(
            hashlib.sha1((key + _WS_MAGIC).encode("ascii")).digest()
        ).decode("ascii")

        handshake = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {hostport}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self._sock.sendall(handshake.encode("ascii"))

        header = bytearray()
        while b"\r\n\r\n" not in header:
            chunk = self._sock.recv(4096)
            if not chunk:
                raise ConnectionError("WebSocket handshake failed")
            header.extend(chunk)
        header_end = header.index(b"\r\n\r\n") + 4
        header_text = header[:header_end].decode("latin-1")
        if "101" not in header_text.splitlines()[0]:
            raise ConnectionError(f"Unexpected WS upgrade response: {header_text.splitlines()[0]}")
        if expected_accept.lower() not in header_text.lower():
            raise ConnectionError("Invalid Sec-WebSocket-Accept header")
        self._leftover = bytes(header[header_end:])

    def _read_exact(self, n: int) -> bytes:
        if len(self._leftover) >= n:
            out = self._leftover[:n]
            self._leftover = self._leftover[n:]
            return out
        buf = bytearray(self._leftover)
        self._leftover = b""
        remaining = n - len(buf)
        buf.extend(_recv_exact(self._sock, remaining))
        return bytes(buf)

    def send_text(self, text: str) -> None:
        payload = text.encode("utf-8")
        mask = os.urandom(4)
        length = len(payload)
        frame = bytearray([0x81])
        if length < 126:
            frame.append(0x80 | length)
        elif length < 65536:
            frame.append(0x80 | 126)
            frame.extend(struct.pack("!H", length))
        else:
            frame.append(0x80 | 127)
            frame.extend(struct.pack("!Q", length))
        frame.extend(mask)
        frame.extend(bytes(b ^ mask[i & 3] for i, b in enumerate(payload)))
        self._sock.sendall(bytes(frame))

    def _send_pong(self, payload: bytes) -> None:
        mask = os.urandom(4)
        length = len(payload)
        frame = bytearray([0x8A, 0x80 | min(length, 125)])
        frame.extend(mask)
        frame.extend(bytes(b ^ mask[i & 3] for i, b in enumerate(payload[:125])))
        self._sock.sendall(bytes(frame))

    def recv_text(self) -> str:
        fragments: list[bytes] = []
        while True:
            b0, b1 = self._read_exact(2)
            fin = bool(b0 & 0x80)
            opcode = b0 & 0x0F
            masked = bool(b1 & 0x80)
            length = b1 & 0x7F
            if length == 126:
                length = struct.unpack("!H", self._read_exact(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", self._read_exact(8))[0]
            mask = self._read_exact(4) if masked else b""
            data = self._read_exact(length) if length else b""
            if masked:
                data = bytes(b ^ mask[i & 3] for i, b in enumerate(data))

            if opcode == 0x8:
                raise ConnectionError("WebSocket closed by browser")
            if opcode == 0x9:
                self._send_pong(data)
                continue
            if opcode == 0xA:
                continue
            if opcode in (0x0, 0x1):
                fragments.append(data)
                if fin:
                    return b"".join(fragments).decode("utf-8", errors="replace")

    def close(self) -> None:
        with contextlib.suppress(OSError):
            self._sock.close()


_CURSOR_JS = r"""
(() => {
  if (window.__cmDemoCursorInstalled) return;
  window.__cmDemoCursorInstalled = true;
  const dot = document.createElement('div');
  dot.id = '__cm_demo_cursor';
  dot.style.cssText = [
    'position:fixed', 'left:-60px', 'top:-60px', 'width:20px', 'height:20px',
    'margin-left:-10px', 'margin-top:-10px', 'border-radius:50%',
    'background:rgba(169,50,38,0.88)', 'border:2.5px solid #fff',
    'box-shadow:0 4px 14px rgba(0,0,0,0.34)', 'pointer-events:none',
    'z-index:2147483647', 'transition:left 0.22s ease, top 0.22s ease, transform 0.12s ease'
  ].join(';');
  document.documentElement.appendChild(dot);

  window.__cmCursorMove = (x, y) => {
    dot.style.left = `${x}px`;
    dot.style.top = `${y}px`;
  };
  window.__cmCursorRipple = (x, y) => {
    window.__cmCursorMove(x, y);
    const ring = document.createElement('div');
    ring.style.cssText = [
      'position:fixed', `left:${x}px`, `top:${y}px`, 'width:16px', 'height:16px',
      'margin-left:-8px', 'margin-top:-8px', 'border-radius:50%',
      'border:3px solid rgba(169,50,38,0.85)', 'pointer-events:none',
      'z-index:2147483646', 'transform:scale(1)', 'opacity:0.95',
      'transition:transform 0.48s cubic-bezier(0.22,1,0.36,1), opacity 0.48s ease-out'
    ].join(';');
    document.documentElement.appendChild(ring);
    requestAnimationFrame(() => {
      ring.style.transform = 'scale(3.6)';
      ring.style.opacity = '0';
    });
    setTimeout(() => ring.remove(), 550);
  };
})();
"""


class ChromeCdpSession:
    """Manage a headless Chrome/Edge process controlled over pure-stdlib CDP."""

    def __init__(
        self,
        *,
        width: int = 1440,
        height: int = 900,
        mobile: bool = False,
        browser_path: str | None = None,
    ) -> None:
        self.width = width
        self.height = height
        self.mobile = mobile
        self.browser_path = find_browser(browser_path)
        if not self.browser_path:
            raise RuntimeError("No local Chrome/Chromium/Edge browser found.")
        self._debug_port = find_free_port()
        self._user_data = tempfile.TemporaryDirectory(prefix="cm-cdp-")
        self._proc: subprocess.Popen[bytes] | None = None
        self._ws: _SimpleWebSocket | None = None
        self._lock = threading.Lock()
        self._next_id = 1

    def __enter__(self) -> Self:
        cmd = [
            self.browser_path,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-dev-shm-usage",
            "--disable-background-networking",
            "--disable-sync",
            "--hide-scrollbars",
            "--mute-audio",
            f"--window-size={self.width},{self.height}",
            f"--remote-debugging-port={self._debug_port}",
            f"--user-data-dir={self._user_data.name}",
            "about:blank",
        ]
        self._proc = subprocess.Popen(
            cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        try:
            ws_url = self._wait_for_page_ws()
            self._ws = _SimpleWebSocket(ws_url, timeout=45.0)
            self.send("Page.enable")
            self.send("Runtime.enable")
            self.send("DOM.enable")
            self.set_viewport(self.width, self.height, mobile=self.mobile)
        except Exception:
            self.__exit__()
            raise
        return self

    def __exit__(self, *_: object) -> None:
        if self._ws is not None:
            self._ws.close()
            self._ws = None
        if self._proc is not None:
            with contextlib.suppress(Exception):
                self._proc.terminate()
                self._proc.wait(timeout=5)
            if self._proc.poll() is None:
                with contextlib.suppress(Exception):
                    self._proc.kill()
            self._proc = None
        with contextlib.suppress(Exception):
            self._user_data.cleanup()

    def _wait_for_page_ws(self, timeout_sec: float = 20.0) -> str:
        deadline = time.monotonic() + timeout_sec
        list_url = f"http://127.0.0.1:{self._debug_port}/json/list"
        while time.monotonic() < deadline:
            try:
                with urllib.request.urlopen(list_url, timeout=1.5) as resp:
                    targets = json.loads(resp.read().decode("utf-8"))
                for item in targets:
                    if item.get("type") == "page" and item.get("webSocketDebuggerUrl"):
                        return str(item["webSocketDebuggerUrl"])
            except (urllib.error.URLError, OSError, json.JSONDecodeError):
                time.sleep(0.15)
        raise RuntimeError(f"Timed out waiting for Chrome CDP on port {self._debug_port}")

    def send(self, method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        with self._lock:
            if self._ws is None:
                raise RuntimeError("CDP WebSocket is not connected")
            req_id = self._next_id
            self._next_id += 1
            payload = json.dumps({"id": req_id, "method": method, "params": params or {}})
            self._ws.send_text(payload)
            while True:
                raw = self._ws.recv_text()
                msg = json.loads(raw)
                if msg.get("id") == req_id:
                    if "error" in msg:
                        raise RuntimeError(f"CDP {method} failed: {msg['error']}")
                    return msg.get("result") or {}

    def set_viewport(self, width: int, height: int, *, mobile: bool = False) -> None:
        self.width = width
        self.height = height
        self.mobile = mobile
        self.send(
            "Emulation.setDeviceMetricsOverride",
            {
                "width": width,
                "height": height,
                "deviceScaleFactor": 1,
                "mobile": mobile,
            },
        )

    def navigate(self, url: str, *, wait_ms: int = 1200) -> None:
        self.send("Page.navigate", {"url": url})
        deadline = time.monotonic() + 15.0
        while time.monotonic() < deadline:
            state = self.eval_js("document.readyState")
            if state == "complete":
                break
            time.sleep(0.1)
        if wait_ms > 0:
            time.sleep(wait_ms / 1000.0)

    def eval_js(self, expression: str, *, await_promise: bool = True) -> Any:
        result = self.send(
            "Runtime.evaluate",
            {
                "expression": expression,
                "returnByValue": True,
                "awaitPromise": await_promise,
            },
        )
        if "exceptionDetails" in result:
            detail = result["exceptionDetails"].get("text", "JS exception")
            raise RuntimeError(f"JS eval error: {detail}")
        return (result.get("result") or {}).get("value")

    def screenshot_png(self, output_path: Path, *, omit_background: bool = False) -> Path:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        if omit_background:
            self.send(
                "Emulation.setDefaultBackgroundColorOverride",
                {"color": {"r": 0, "g": 0, "b": 0, "a": 0}},
            )
        try:
            res = self.send("Page.captureScreenshot", {"format": "png", "fromSurface": True})
            data = base64.b64decode(res["data"])
            output_path.write_bytes(data)
            return output_path
        finally:
            if omit_background:
                with contextlib.suppress(Exception):
                    self.send("Emulation.setDefaultBackgroundColorOverride", {})

    def screenshot_jpeg_bytes(self, *, quality: int = 86) -> bytes:
        res = self.send(
            "Page.captureScreenshot",
            {"format": "jpeg", "quality": quality, "fromSurface": True},
        )
        return base64.b64decode(res["data"])

    def render_html_to_png(
        self,
        html: str,
        output_path: Path,
        *,
        width: int = 1920,
        height: int = 1080,
        transparent: bool = False,
        wait_ms: int = 250,
    ) -> Path:
        self.set_viewport(width, height, mobile=False)
        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".html", encoding="utf-8", delete=False
        ) as tmp:
            tmp.write(html)
            tmp_path = Path(tmp.name)
        try:
            self.navigate(tmp_path.resolve().as_uri(), wait_ms=wait_ms)
            return self.screenshot_png(output_path, omit_background=transparent)
        finally:
            with contextlib.suppress(OSError):
                tmp_path.unlink()

    def install_cursor_overlay(self) -> None:
        self.eval_js(_CURSOR_JS)

    def move_click_text(
        self,
        text_substring: str,
        *,
        selector: str = "button, uni-button, a, [role='tab'], [role='radio'], uni-view, view, uni-text, text",
        exact: bool = False,
        wait_ms: int = 400,
    ) -> bool:
        js = f"""
        (() => {{
          const target = {json.dumps(text_substring)};
          const exact = {json.dumps(exact)};
          const nodes = Array.from(document.querySelectorAll({json.dumps(selector)}));
          const visible = nodes.filter(el => {{
            const r = el.getBoundingClientRect();
            return r.width > 4 && r.height > 4 && r.bottom > 0 && r.right > 0;
          }});
          const matches = visible.filter(el => {{
            const t = (el.innerText || el.textContent || '').trim();
            return exact ? t === target : t.includes(target);
          }});
          if (!matches.length) return null;
          // Prefer innermost matching element (avoid clicking outer uni-view card containers)
          const hit = matches.find(el => !matches.some(other => other !== el && el.contains(other))) || matches[0];
          hit.scrollIntoView({{ block: 'center', inline: 'center' }});
          const r = hit.getBoundingClientRect();
          const x = Math.round(r.left + r.width / 2);
          const y = Math.round(r.top + r.height / 2);
          if (window.__cmCursorRipple) window.__cmCursorRipple(x, y);
          hit.click();
          return {{ x, y, tag: hit.tagName, text: (hit.innerText || '').trim().slice(0, 40) }};
        }})();
        """
        hit = self.eval_js(js)
        if wait_ms > 0:
            time.sleep(wait_ms / 1000.0)
        return bool(hit)

    def move_click_selector(self, selector: str, *, wait_ms: int = 350) -> bool:
        js = f"""
        (() => {{
          const el = document.querySelector({json.dumps(selector)});
          if (!el) return null;
          el.scrollIntoView({{ block: 'center', inline: 'center' }});
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) return null;
          const x = Math.round(r.left + r.width / 2);
          const y = Math.round(r.top + r.height / 2);
          if (window.__cmCursorMove) window.__cmCursorMove(x, y);
          if (window.__cmCursorRipple) window.__cmCursorRipple(x, y);
          el.click();
          return {{ x, y }};
        }})();
        """
        hit = self.eval_js(js)
        if wait_ms > 0:
            time.sleep(wait_ms / 1000.0)
        return bool(hit)

    def wait_for_js(self, expr: str, *, timeout_sec: float = 5.0, poll_ms: int = 80) -> bool:
        deadline = time.monotonic() + timeout_sec
        while time.monotonic() < deadline:
            if bool(self.eval_js(expr)):
                return True
            time.sleep(poll_ms / 1000.0)
        return bool(self.eval_js(expr))

    def fill_by_placeholder(self, placeholder_substr: str, value: str) -> bool:
        js = f"""
        (() => {{
          const key = {json.dumps(placeholder_substr)};
          const val = {json.dumps(value)};
          const inputs = Array.from(document.querySelectorAll('input, textarea'));
          const el = inputs.find(i => {{
            const ph = i.getAttribute('placeholder') || '';
            if (ph.includes(key)) return true;
            const wrap = i.closest('.uni-input-wrapper, .uni-textarea-wrapper, uni-input, uni-textarea');
            if (!wrap) return false;
            const sib = wrap.querySelector('.uni-input-placeholder, .uni-textarea-placeholder, .input-placeholder');
            return !!sib && (sib.textContent || '').includes(key);
          }});
          if (!el) return false;
          el.focus();
          const proto = el.tagName === 'TEXTAREA'
            ? HTMLTextAreaElement.prototype
            : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
          if (setter) setter.call(el, val);
          else el.value = val;
          el.dispatchEvent(new Event('input', {{ bubbles: true }}));
          el.dispatchEvent(new Event('change', {{ bubbles: true }}));
          return true;
        }})();
        """
        return bool(self.eval_js(js))

    def fill_by_selector(self, selector: str, value: str, *, wait_ms: int = 120) -> bool:
        js = f"""
        (() => {{
          const el = document.querySelector({json.dumps(selector)});
          const val = {json.dumps(value)};
          if (!el) return false;
          el.scrollIntoView({{ block: 'center', inline: 'center' }});
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {{
            const x = Math.round(r.left + r.width / 2);
            const y = Math.round(r.top + r.height / 2);
            if (window.__cmCursorMove) window.__cmCursorMove(x, y);
            if (window.__cmCursorRipple) window.__cmCursorRipple(x, y);
          }}
          el.focus();
          const proto = el.tagName === 'TEXTAREA'
            ? HTMLTextAreaElement.prototype
            : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
          if (setter) setter.call(el, val);
          else el.value = val;
          el.dispatchEvent(new Event('input', {{ bubbles: true }}));
          el.dispatchEvent(new Event('change', {{ bubbles: true }}));
          return true;
        }})();
        """
        ok = bool(self.eval_js(js))
        if wait_ms > 0:
            time.sleep(wait_ms / 1000.0)
        return ok

    def set_file_input_files(self, selector: str, files: list[str]) -> bool:
        """Attach local files to an <input type=file> via CDP (no OS file picker)."""
        doc = self.send("DOM.getDocument", {"depth": 0})
        root_id = (doc.get("root") or {}).get("nodeId")
        if not root_id:
            return False
        found = self.send("DOM.querySelector", {"nodeId": root_id, "selector": selector})
        node_id = found.get("nodeId")
        if not node_id:
            return False
        self.send("DOM.setFileInputFiles", {"nodeId": node_id, "files": list(files)})
        return True

    def smooth_scroll_to(self, y: int, *, wait_ms: int = 450) -> None:
        self.eval_js(f"window.scrollTo({{ top: {int(y)}, behavior: 'smooth' }});")
        if wait_ms > 0:
            time.sleep(wait_ms / 1000.0)


class FrameClipRecorder:
    """Poll CDP JPEG screenshots and encode them into an exact-duration H.264 MP4 clip."""

    def __init__(
        self,
        session: ChromeCdpSession,
        frames_dir: Path,
        *,
        interval_sec: float = 0.08,
        quality: int = 86,
    ) -> None:
        self.session = session
        self.frames_dir = frames_dir
        self.interval_sec = interval_sec
        self.quality = quality
        self.frames: list[tuple[float, Path]] = []
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._t0 = 0.0
        self._idx = 0

    def start(self) -> None:
        self.frames_dir.mkdir(parents=True, exist_ok=True)
        self._t0 = time.monotonic()
        self._stop.clear()
        self._capture_one()
        self._thread = threading.Thread(target=self._loop, daemon=True)
        self._thread.start()

    def _capture_one(self) -> None:
        with contextlib.suppress(Exception):
            raw = self.session.screenshot_jpeg_bytes(quality=self.quality)
            ts = max(0.0, time.monotonic() - self._t0)
            self._idx += 1
            fp = self.frames_dir / f"f_{self._idx:05d}.jpg"
            fp.write_bytes(raw)
            self.frames.append((ts, fp))

    def _loop(self) -> None:
        while not self._stop.is_set():
            started = time.monotonic()
            self._capture_one()
            elapsed = time.monotonic() - started
            wait = max(0.01, self.interval_sec - elapsed)
            self._stop.wait(wait)

    def stop_and_encode(
        self,
        output_mp4: Path,
        target_duration: float,
        *,
        width: int,
        height: int,
        fps: int = 30,
    ) -> Path:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=5)
        self._capture_one()
        if not self.frames:
            raise RuntimeError(f"No frames captured for {output_mp4}")

        ordered = sorted(self.frames, key=lambda item: item[0])
        last_ts = ordered[-1][0]
        scale = (
            (target_duration - 0.05) / last_ts
            if last_ts > target_duration and last_ts > 0.5
            else 1.0
        )

        lines: list[str] = []
        for idx, (ts, fp) in enumerate(ordered):
            t_cur = max(0.0, ts * scale)
            if idx < len(ordered) - 1:
                dt = max(0.01, ordered[idx + 1][0] * scale - t_cur)
            else:
                dt = max(0.05, target_duration - t_cur)
            lines.append(f"file '{fp.resolve().as_posix()}'")
            lines.append(f"duration {dt:.4f}")
        lines.append(f"file '{ordered[-1][1].resolve().as_posix()}'")

        concat_file = self.frames_dir / "concat.txt"
        concat_file.write_text("\n".join(lines) + "\n", encoding="utf-8")

        output_mp4.parent.mkdir(parents=True, exist_ok=True)
        cmd = [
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
            str(concat_file),
            "-vf",
            (
                f"fps={fps},scale={width}:{height}:force_original_aspect_ratio=decrease,"
                f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=#f5f1e8,format=yuv420p,setsar=1"
            ),
            "-t",
            f"{target_duration:.3f}",
            "-an",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            str(output_mp4),
        ]
        res = subprocess.run(cmd, check=False, capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(f"FFmpeg encode failed for {output_mp4}: {res.stderr[-1000:]}")
        return output_mp4


class _QuietSpaHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        return

    def do_GET(self) -> None:
        if self.path.split("?", 1)[0] == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return
        target = self.translate_path(self.path)
        if not Path(target).exists() and not Path(self.path).suffix:
            self.path = "/index.html"
        super().do_GET()


@contextlib.contextmanager
def start_isolated_servers(
    repo_root: Path,
    db_path: Path,
    *,
    prefer_port: int = 8000,
    add_overlap_session: bool = False,
) -> Iterator[tuple[str, str]]:
    """Run ConfMind FastAPI backend (with Web dist) + Miniprogram H5 server in threads."""
    db_path.parent.mkdir(parents=True, exist_ok=True)
    app = create_app(db_path=db_path)

    if add_overlap_session:
        with contextlib.suppress(Exception):
            db.create_session(
                db_path,
                "PTU-2026",
                m.SessionCreate(
                    title="分论坛 B：可信大模型与智能体评测",
                    speaker="许清澜（演示）",
                    affiliation="PTU 人工智能研究院",
                    track="智能体评测",
                    room="紫霄报告厅 B204",
                    start_time="2026-12-28 14:30",
                    end_time="2026-12-28 16:00",
                    abstract="面向高校场景的大模型评测基准与安全护栏实践（演示重叠议程）。",
                    sort_order=50,
                ),
            )

    backend_port = find_free_port(prefer_port)
    h5_port = find_free_port(14174)

    uv_config = uvicorn.Config(
        app,
        host="127.0.0.1",
        port=backend_port,
        log_level="warning",
        access_log=False,
    )
    uv_server = uvicorn.Server(uv_config)
    uv_thread = threading.Thread(target=uv_server.run, daemon=True)
    uv_thread.start()

    h5_dir = repo_root / "miniprogram" / "dist" / "build" / "h5"
    handler = functools.partial(_QuietSpaHandler, directory=str(h5_dir))
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", h5_port), handler)
    h5_thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    h5_thread.start()

    backend_url = f"http://127.0.0.1:{backend_port}"
    h5_url = f"http://127.0.0.1:{h5_port}"

    deadline = time.monotonic() + 15.0
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(f"{backend_url}/api/v1/health", timeout=1.5) as resp:
                if resp.status == 200:
                    break
        except (urllib.error.URLError, OSError, TimeoutError):
            time.sleep(0.15)
    else:
        uv_server.should_exit = True
        httpd.shutdown()
        raise RuntimeError(f"Backend did not become healthy at {backend_url}")

    try:
        yield backend_url, h5_url
    finally:
        uv_server.should_exit = True
        uv_thread.join(timeout=5)
        with contextlib.suppress(Exception):
            httpd.shutdown()
            httpd.server_close()
        h5_thread.join(timeout=5)
