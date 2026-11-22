"""Read-only MCP tools for the isolated NousResearch Hermes Agent.

No database credentials are available here. The tools call narrow Mudaala
application endpoints through the signed service identity. Merchant and
supplier-restock reads require short-lived encrypted capabilities minted for
the currently signed-in account.
"""
from __future__ import annotations

import hashlib
import hmac
import json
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


def _signed_headers(path: str, method: str = "GET", body: bytes = b"") -> dict[str, str]:
    caller = _required("MUDAALA_HERMES_TOOL_CALLER_ID")
    secret_id = _required("MUDAALA_HERMES_TOOL_SECRET_ID")
    secret = _required("MUDAALA_HERMES_TOOL_SECRET")
    timestamp = str(int(time.time()))
    nonce = secrets.token_hex(16)
    body_hash = hashlib.sha256(body).hexdigest()
    canonical = "\n".join([caller, secret_id, method.upper(), path, timestamp, nonce, body_hash])
    signature = hmac.new(secret.encode(), canonical.encode(), hashlib.sha256).hexdigest()
    return {
        "x-mudaala-hermes-caller": caller,
        "x-mudaala-hermes-secret-id": secret_id,
        "x-mudaala-hermes-timestamp": timestamp,
        "x-mudaala-hermes-nonce": nonce,
        "x-mudaala-hermes-signature": signature,
    }


def _request_mudaala(method: str, path: str, body: bytes = b"") -> dict[str, Any]:
    base_url = _required("MUDAALA_HERMES_TOOL_API_URL").rstrip("/")
    headers = _signed_headers(path, method, body)
    if method.upper() == "POST":
        headers["content-type"] = "application/json"
    try:
        if method.upper() == "GET":
            response = httpx.get(
                f"{base_url}{path}",
                headers=headers,
                timeout=10.0,
                follow_redirects=False,
            )
        else:
            response = httpx.post(
                f"{base_url}{path}",
                headers=headers,
                content=body,
                timeout=10.0,
                follow_redirects=False,
            )
    except httpx.TimeoutException as error:
        raise RuntimeError("Mudaala internal tool request timed out") from error
    except httpx.TransportError as error:
        raise RuntimeError("Mudaala internal tool service is unreachable") from error
    if response.status_code == 401:
        raise RuntimeError("Mudaala rejected the Hermes service identity or scoped capability")
    if response.status_code == 429 or response.status_code >= 500:
        raise RuntimeError("Mudaala internal tool service is temporarily unavailable")
    if response.status_code >= 400:
        raise RuntimeError(f"Mudaala internal tool request failed ({response.status_code})")
    data = response.json()
    if not isinstance(data, dict):
        raise RuntimeError("Mudaala internal tool returned an invalid response")
    return data


def _get_mudaala(path: str) -> dict[str, Any]:
    return _request_mudaala("GET", path)


def _post_mudaala(path: str, payload: dict[str, Any]) -> dict[str, Any]:
    body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return _request_mudaala("POST", path, body)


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


@mudaala.tool(title="Get my Mudaala shop performance", annotations=READ_ONLY)
def get_my_merchant_performance(capability: str) -> dict[str, Any]:
    """Analyse the requesting merchant's shop only using its short-lived encrypted capability.

    The capability is minted by Mudaala after checking the signed-in merchant session.
    Never request or accept a merchant id, phone number or shop name from the model.
    """
    if not isinstance(capability, str) or not (40 <= len(capability) <= 4096):
        raise ValueError("A valid owner-scoped merchant capability is required")
    return _post_mudaala(
        "/api/internal/hermes/merchant-performance",
        {"capability": capability},
    )


@mudaala.tool(title="Get my supplier restock context", annotations=READ_ONLY)
def get_my_supplier_restock_context(capability: str) -> dict[str, Any]:
    """Read only the signed-in retailer's accepted supplier agreements and inventory.

    Mudaala mints the encrypted capability from the retailer's authenticated session.
    Never request or accept a retailer id, supplier id, phone number or shop name.
    """
    if not isinstance(capability, str) or not (40 <= len(capability) <= 4096):
        raise ValueError("A valid retailer-scoped restock capability is required")
    return _post_mudaala(
        "/api/internal/hermes/supplier-restock",
        {"capability": capability},
    )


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
