"""Read-only MCP tools for the isolated NousResearch Hermes Agent.

No database credentials are available here. Each tool makes a signed GET
request to a narrow Mudaala application endpoint returning aggregate data.
"""
from __future__ import annotations

import hashlib
import hmac
import os
import secrets
import time
from typing import Any

import httpx
from mcp.server import MCPServer
from mcp.server.transport_security import TransportSecuritySettings
from mcp.types import ToolAnnotations
from starlette.responses import JSONResponse


def _required(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise RuntimeError(f"{name} must be configured")
    return value


def _signed_headers(path: str) -> dict[str, str]:
    caller = _required("MUDAALA_HERMES_TOOL_CALLER_ID")
    secret_id = _required("MUDAALA_HERMES_TOOL_SECRET_ID")
    secret = _required("MUDAALA_HERMES_TOOL_SECRET")
    timestamp = str(int(time.time()))
    nonce = secrets.token_hex(16)
    body_hash = hashlib.sha256(b"").hexdigest()
    canonical = "\n".join([caller, secret_id, "GET", path, timestamp, nonce, body_hash])
    signature = hmac.new(secret.encode(), canonical.encode(), hashlib.sha256).hexdigest()
    return {
        "x-mudaala-hermes-caller": caller,
        "x-mudaala-hermes-secret-id": secret_id,
        "x-mudaala-hermes-timestamp": timestamp,
        "x-mudaala-hermes-nonce": nonce,
        "x-mudaala-hermes-signature": signature,
    }


def _get_mudaala(path: str) -> dict[str, Any]:
    base_url = _required("MUDAALA_HERMES_TOOL_API_URL").rstrip("/")
    try:
        response = httpx.get(
            f"{base_url}{path}",
            headers=_signed_headers(path),
            timeout=10.0,
            follow_redirects=False,
        )
    except httpx.TimeoutException as error:
        raise RuntimeError("Mudaala internal tool request timed out") from error
    except httpx.TransportError as error:
        raise RuntimeError("Mudaala internal tool service is unreachable") from error
    if response.status_code == 401:
        raise RuntimeError("Mudaala rejected the Hermes service identity")
    if response.status_code == 429 or response.status_code >= 500:
        raise RuntimeError("Mudaala internal tool service is temporarily unavailable")
    if response.status_code >= 400:
        raise RuntimeError(f"Mudaala internal tool request failed ({response.status_code})")
    data = response.json()
    if not isinstance(data, dict):
        raise RuntimeError("Mudaala internal tool returned an invalid response")
    return data


mudaala = MCPServer("Mudaala internal operations")
READ_ONLY = ToolAnnotations(
    read_only_hint=True,
    destructive_hint=False,
    idempotent_hint=True,
    open_world_hint=False,
)


@mudaala.tool(title="Get Mudaala platform overview", annotations=READ_ONLY)
def get_platform_overview() -> dict[str, Any]:
    """Read aggregate platform counts and activity, without personal records."""
    return _get_mudaala("/api/internal/hermes/overview")


@mudaala.tool(title="Check Mudaala platform health", annotations=READ_ONLY)
def get_platform_health() -> dict[str, Any]:
    """Check whether the Mudaala application and its database are responding."""
    return _get_mudaala("/api/internal/hermes/health")


class BearerAuth:
    """Constant-time bearer authentication around the MCP ASGI application."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            expected = os.environ.get("MUDAALA_MCP_TOKEN", "")
            supplied = dict(scope.get("headers", [])).get(b"authorization", b"").decode("latin-1")
            if not expected:
                response = JSONResponse({"error": "MCP service is not configured"}, status_code=503)
                await response(scope, receive, send)
                return
            if not hmac.compare_digest(supplied, f"Bearer {expected}"):
                response = JSONResponse({"error": "Unauthorized"}, status_code=401)
                await response(scope, receive, send)
                return
        await self.app(scope, receive, send)


app = BearerAuth(mudaala.streamable_http_app(
    streamable_http_path="/mcp",
    stateless_http=True,
    json_response=True,
    host="0.0.0.0",
    transport_security=TransportSecuritySettings(
        allowed_hosts=["mudaala-hermes-tools:8765"],
        allowed_origins=[],
    ),
))


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("MUDAALA_MCP_PORT", "8765")))
