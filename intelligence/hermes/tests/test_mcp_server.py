import hashlib
import hmac

from starlette.testclient import TestClient

from hermes.mcp_server import _signed_headers, app


def test_mcp_service_signature_matches_mudaala_hmac_contract(monkeypatch):
    monkeypatch.setenv("MUDAALA_HERMES_TOOL_CALLER_ID", "nous-hermes")
    monkeypatch.setenv("MUDAALA_HERMES_TOOL_SECRET_ID", "secret-v1")
    monkeypatch.setenv("MUDAALA_HERMES_TOOL_SECRET", "test-shared-secret")
    monkeypatch.setattr("hermes.mcp_server.time.time", lambda: 1_800_000_000)
    monkeypatch.setattr("hermes.mcp_server.secrets.token_hex", lambda _n: "a" * 32)

    path = "/api/internal/hermes/overview"
    headers = _signed_headers(path)
    body_hash = hashlib.sha256(b"").hexdigest()
    canonical = "\n".join([
        "nous-hermes",
        "secret-v1",
        "GET",
        path,
        "1800000000",
        "a" * 32,
        body_hash,
    ])
    expected = hmac.new(
        b"test-shared-secret",
        canonical.encode(),
        hashlib.sha256,
    ).hexdigest()

    assert headers["x-mudaala-hermes-caller"] == "nous-hermes"
    assert headers["x-mudaala-hermes-secret-id"] == "secret-v1"
    assert headers["x-mudaala-hermes-timestamp"] == "1800000000"
    assert headers["x-mudaala-hermes-nonce"] == "a" * 32
    assert headers["x-mudaala-hermes-signature"] == expected


def test_mcp_http_endpoint_fails_closed_without_bearer_token(monkeypatch):
    monkeypatch.setenv("MUDAALA_MCP_TOKEN", "expected-private-token")
    client = TestClient(app)

    response = client.post(
        "/mcp",
        headers={"Host": "mudaala-hermes-tools:8765"},
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}},
    )

    assert response.status_code == 401
    assert response.json() == {"error": "Unauthorized"}


def test_mcp_http_endpoint_fails_closed_when_service_token_is_unconfigured(monkeypatch):
    monkeypatch.delenv("MUDAALA_MCP_TOKEN", raising=False)
    client = TestClient(app)

    response = client.post(
        "/mcp",
        headers={"Host": "mudaala-hermes-tools:8765"},
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}},
    )

    assert response.status_code == 503
    assert response.json() == {"error": "MCP service is not configured"}
