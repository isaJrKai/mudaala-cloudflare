import hashlib
import hmac

from starlette.testclient import TestClient

from hermes.mcp_server import _post_mudaala, _signed_headers, app, get_my_supplier_restock_context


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


def test_mcp_post_signature_binds_the_exact_merchant_capability_body(monkeypatch):
    monkeypatch.setenv("MUDAALA_HERMES_TOOL_CALLER_ID", "nous-hermes")
    monkeypatch.setenv("MUDAALA_HERMES_TOOL_SECRET_ID", "secret-v1")
    monkeypatch.setenv("MUDAALA_HERMES_TOOL_SECRET", "test-shared-secret")
    monkeypatch.setattr("hermes.mcp_server.time.time", lambda: 1_800_000_000)
    monkeypatch.setattr("hermes.mcp_server.secrets.token_hex", lambda _n: "b" * 32)

    path = "/api/internal/hermes/merchant-performance"
    body = b'{"capability":"v1.encrypted-merchant-grant"}'
    headers = _signed_headers(path, "POST", body)
    body_hash = hashlib.sha256(body).hexdigest()
    canonical = "\n".join([
        "nous-hermes",
        "secret-v1",
        "POST",
        path,
        "1800000000",
        "b" * 32,
        body_hash,
    ])
    expected = hmac.new(b"test-shared-secret", canonical.encode(), hashlib.sha256).hexdigest()
    assert headers["x-mudaala-hermes-signature"] == expected
    assert headers["x-mudaala-hermes-nonce"] == "b" * 32


def test_merchant_performance_tool_posts_only_the_encrypted_capability(monkeypatch):
    monkeypatch.setenv("MUDAALA_HERMES_TOOL_API_URL", "https://mudaala.store")
    monkeypatch.setenv("MUDAALA_HERMES_TOOL_CALLER_ID", "nous-hermes")
    monkeypatch.setenv("MUDAALA_HERMES_TOOL_SECRET_ID", "secret-v1")
    monkeypatch.setenv("MUDAALA_HERMES_TOOL_SECRET", "test-shared-secret")
    seen = {}

    class FakeResponse:
        status_code = 200

        def json(self):
            return {"ok": True, "analysis": {"insights": []}}

    def fake_post(url, **kwargs):
        seen["url"] = url
        seen.update(kwargs)
        return FakeResponse()

    monkeypatch.setattr("hermes.mcp_server.httpx.post", fake_post)
    result = _post_mudaala(
        "/api/internal/hermes/merchant-performance",
        {"capability": "v1.encrypted-merchant-grant"},
    )
    assert result == {"ok": True, "analysis": {"insights": []}}
    assert seen["url"] == "https://mudaala.store/api/internal/hermes/merchant-performance"
    assert seen["content"] == b'{"capability":"v1.encrypted-merchant-grant"}'
    assert seen["headers"]["x-mudaala-hermes-timestamp"]
    assert seen["headers"]["x-mudaala-hermes-nonce"]
    assert "merchant_id" not in seen["content"].decode()


def test_supplier_restock_tool_posts_only_the_encrypted_retailer_capability(monkeypatch):
    monkeypatch.setenv("MUDAALA_HERMES_TOOL_API_URL", "https://mudaala.store")
    monkeypatch.setenv("MUDAALA_HERMES_TOOL_CALLER_ID", "nous-hermes")
    monkeypatch.setenv("MUDAALA_HERMES_TOOL_SECRET_ID", "secret-v1")
    monkeypatch.setenv("MUDAALA_HERMES_TOOL_SECRET", "test-shared-secret")
    seen = {}

    class FakeResponse:
        status_code = 200

        def json(self):
            return {"ok": True, "suppliers": [], "inventory": {"tracked_products": []}}

    def fake_post(url, **kwargs):
        seen["url"] = url
        seen.update(kwargs)
        return FakeResponse()

    monkeypatch.setattr("hermes.mcp_server.httpx.post", fake_post)
    result = _post_mudaala(
        "/api/internal/hermes/supplier-restock",
        {"capability": "v1.encrypted-retailer-restock-grant"},
    )
    assert result["ok"] is True
    assert seen["url"] == "https://mudaala.store/api/internal/hermes/supplier-restock"
    assert seen["content"] == b'{"capability":"v1.encrypted-retailer-restock-grant"}'
    assert "retailer_id" not in seen["content"].decode()
    assert "supplier_id" not in seen["content"].decode()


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


def test_supplier_restock_mcp_tool_uses_only_its_capability_endpoint(monkeypatch):
    capability = "v1.encrypted-retailer-restock-grant"
    seen = {}

    def fake_post(path, payload):
        seen["path"] = path
        seen["payload"] = payload
        return {"ok": True, "suppliers": [], "inventory": {"tracked_products": []}}

    monkeypatch.setattr("hermes.mcp_server._post_mudaala", fake_post)
    result = get_my_supplier_restock_context(capability)

    assert result["ok"] is True
    assert seen == {
        "path": "/api/internal/hermes/supplier-restock",
        "payload": {"capability": capability},
    }


def test_supplier_restock_mcp_tool_rejects_invalid_capability():
    import pytest

    with pytest.raises(ValueError, match="retailer-scoped"):
        get_my_supplier_restock_context("short")
