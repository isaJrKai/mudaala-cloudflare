"""Operator smoke check for the live NousResearch Hermes API tool surface.

Run inside the control-plane container after the three-service stack starts:
    python -m hermes.verify_nous_runtime

This performs an authenticated read-only GET /v1/toolsets. It does not make
an inference request or incur model-provider usage.
"""
from __future__ import annotations

import json
import sys

from .nous_backend import NousHermesBackend


def main() -> int:
    try:
        backend = NousHermesBackend.from_environment()
        tools = backend.verify_runtime_tool_surface()
    except Exception as error:  # noqa: BLE001 - print a safe, bounded operator result
        print(f"NousResearch Hermes runtime verification failed: {type(error).__name__}: {error}", file=sys.stderr)
        return 1
    print(json.dumps({
        "ok": True,
        "runtime": "NousResearch Hermes Agent",
        "api_server_platform": "api_server",
        "verified_tools": list(tools),
        "inference_performed": False,
    }, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
