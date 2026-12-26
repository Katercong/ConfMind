"""本地启动 CLI：uv run python -m confmind.cli"""

from __future__ import annotations

import os

import uvicorn


def main() -> None:
    host = os.getenv("CONFMIND_HOST", "127.0.0.1")
    port = int(os.getenv("CONFMIND_PORT", "8000"))
    reload_enabled = os.getenv("CONFMIND_RELOAD", "").lower() in {"1", "true", "yes"}
    uvicorn.run("confmind.api:app", host=host, port=port, reload=reload_enabled)


if __name__ == "__main__":
    main()
