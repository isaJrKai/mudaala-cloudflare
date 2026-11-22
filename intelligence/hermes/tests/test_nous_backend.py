import json
import httpx
import pytest

from hermes.budget import BudgetState
from hermes.contracts import BudgetExceeded, TaskCancelledCooperative
from hermes.nous_backend import MERCHANT_ANALYTICS_TASK_TYPE, SUPPLIER_RESTOCK_TASK_TYPE, NousHermesBackend, TASK_TYPE, TransientBackendError


def make_budget(tokens=128):
    return BudgetState(max_steps=4, max_seconds=30, max_tool_calls=3, max_model_tokens=tokens)

def approved_toolset():
    return {
        "object": "list",
        "platform": "api_server",
        "data": [{
            "name": "mudaala",
            "enabled": True,
            "configured": True,
            "tools": [
                "mcp__mudaala__get_platform_health",
                "mcp__mudaala__get_platform_overview",
                "mcp__mudaala__get_my_merchant_performance",
                "mcp__mudaala__get_my_supplier_restock_context",
            ],
        }],
    }


def with_toolset(handler):
    def dispatch(request):
        if request.url.path.endswith("/toolsets"):
            return httpx.Response(200, json=approved_toolset())
        return handler(request)
    return dispatch



def test_live_tool_surface_probe_accepts_only_the_four_approved_mudaala_tools():
    payload = {
        "object": "list",
        "platform": "api_server",
        "data": [
            {
                "name": "mudaala",
                "enabled": True,
                "configured": True,
                "tools": [
                    "mcp__mudaala__get_platform_health",
                    "mcp__mudaala__get_platform_overview",
                    "mcp__mudaala__get_my_merchant_performance",
                    "mcp__mudaala__get_my_supplier_restock_context",
                ],
            },
            {
                "name": "terminal",
                "enabled": False,
                "configured": True,
                "tools": ["terminal", "process_manage"],
            },
        ],
    }
    client = httpx.Client(transport=httpx.MockTransport(
        lambda request: httpx.Response(200, json=payload)
    ))
    backend = NousHermesBackend(
        enabled=True, base_url="http://hermes:8642/v1", api_key="private", client=client
    )

    assert backend.verify_runtime_tool_surface() == (
        "mcp__mudaala__get_my_merchant_performance",
        "mcp__mudaala__get_my_supplier_restock_context",
        "mcp__mudaala__get_platform_health",
        "mcp__mudaala__get_platform_overview",
    )


def test_live_tool_surface_probe_rejects_any_additional_enabled_tool():
    payload = {
        "object": "list",
        "platform": "api_server",
        "data": [
            {
                "name": "mudaala",
                "enabled": True,
                "configured": True,
                "tools": [
                    "mcp__mudaala__get_platform_health",
                    "mcp__mudaala__get_platform_overview",
                    "mcp__mudaala__get_my_merchant_performance",
                    "mcp__mudaala__get_my_supplier_restock_context",
                    "terminal",
                ],
            },
        ],
    }
    client = httpx.Client(transport=httpx.MockTransport(
        lambda request: httpx.Response(200, json=payload)
    ))
    backend = NousHermesBackend(
        enabled=True, base_url="http://hermes:8642/v1", api_key="private", client=client
    )

    with pytest.raises(RuntimeError, match="NOUS_RUNTIME_TOOL_SURFACE_MISMATCH"):
        backend.verify_runtime_tool_surface()


def test_live_tool_surface_probe_rejects_malformed_or_wrong_platform_payload():
    client = httpx.Client(transport=httpx.MockTransport(
        lambda request: httpx.Response(200, json={"object": "list", "platform": "cli", "data": []})
    ))
    backend = NousHermesBackend(
        enabled=True, base_url="http://hermes:8642/v1", api_key="private", client=client
    )

    with pytest.raises(RuntimeError, match="NOUS_RUNTIME_TOOLSET_RESPONSE_INVALID"):
        backend.verify_runtime_tool_surface()


def test_live_tool_surface_probe_is_read_only_and_authenticates_to_upstream():
    seen = {}

    def handler(request):
        seen["method"] = request.method
        seen["url"] = str(request.url)
        seen["authorization"] = request.headers.get("authorization")
        return httpx.Response(200, json={
            "object": "list",
            "platform": "api_server",
            "data": [{
                "name": "mudaala",
                "enabled": True,
                "configured": True,
                "tools": [
                    "mcp__mudaala__get_platform_health",
                    "mcp__mudaala__get_platform_overview",
                    "mcp__mudaala__get_my_merchant_performance",
                    "mcp__mudaala__get_my_supplier_restock_context",
                ],
            }],
        })

    client = httpx.Client(transport=httpx.MockTransport(handler))
    backend = NousHermesBackend(
        enabled=True, base_url="http://hermes:8642/v1", api_key="private", client=client
    )
    backend.verify_runtime_tool_surface()

    assert seen == {
        "method": "GET",
        "url": "http://hermes:8642/v1/toolsets",
        "authorization": "Bearer private",
    }


def test_runtime_is_disabled_by_default(monkeypatch):
    monkeypatch.delenv("NOUS_HERMES_ENABLED", raising=False)
    monkeypatch.delenv("NOUS_HERMES_API_URL", raising=False)
    monkeypatch.delenv("NOUS_HERMES_API_KEY", raising=False)
    backend = NousHermesBackend.from_environment()
    assert not backend.handles(TASK_TYPE)
    assert not backend.handles(MERCHANT_ANALYTICS_TASK_TYPE)
    assert not backend.handles(SUPPLIER_RESTOCK_TASK_TYPE)


def test_enabled_runtime_requires_api_credentials():
    with pytest.raises(RuntimeError, match="NOUS_HERMES_API_URL"):
        NousHermesBackend(enabled=True)


def test_runtime_requires_explicit_output_token_budget():
    backend = NousHermesBackend(enabled=True, base_url="http://hermes:8642/v1", api_key="test")
    with pytest.raises(BudgetExceeded, match="MODEL_OUTPUT_TOKEN_BUDGET_REQUIRED"):
        backend.execute(TASK_TYPE, {"request": "Check platform health"}, make_budget(0))


def test_real_agent_api_request_and_response_parsing():
    seen = {}

    def handler(request):
        seen["url"] = str(request.url)
        seen["auth"] = request.headers["authorization"]
        seen["body"] = request.read().decode()
        return httpx.Response(200, json={
            "choices": [{"message": {"content": "Mudaala is operational."}, "finish_reason": "stop"}],
            "usage": {"total_tokens": 73},
        })

    client = httpx.Client(transport=httpx.MockTransport(with_toolset(handler)))
    backend = NousHermesBackend(enabled=True, base_url="http://hermes:8642/v1", api_key="private", client=client)
    result = backend.execute(TASK_TYPE, {"request": "Check platform health"}, make_budget())
    assert seen["url"] == "http://hermes:8642/v1/chat/completions"
    assert seen["auth"] == "Bearer private"
    assert '"max_tokens":128' in seen["body"]
    assert result.summary == "Mudaala is operational."
    assert result.model_tokens_used == 73
    assert result.confidence is None


def test_merchant_performance_task_uses_only_the_scoped_tool_and_redacts_capability():
    seen = {}
    capability = "v1." + "a" * 72

    def handler(request):
        seen["body"] = request.read().decode()
        return httpx.Response(200, json={
            "choices": [{
                "message": {"content": "Your engagement improved. " + capability},
                "finish_reason": "stop",
            }],
            "usage": {"total_tokens": 48},
        })

    client = httpx.Client(transport=httpx.MockTransport(with_toolset(handler)))
    backend = NousHermesBackend(enabled=True, base_url="http://hermes:8642/v1", api_key="private", client=client)
    result = backend.execute(
        MERCHANT_ANALYTICS_TASK_TYPE,
        {
            "request": "Analyse my shop performance",
            "context": {"merchant_capability": capability, "period_days": 28},
        },
        make_budget(),
    )

    body = json.loads(seen["body"])
    messages = body["messages"]
    user_payload = json.loads(messages[1]["content"])
    assert user_payload["policy"]["allowed_tools"] == ["get_my_merchant_performance"]
    assert user_payload["context"]["merchant_capability"] == capability
    assert result.summary == "Your engagement improved. [redacted]"
    assert capability not in result.summary


def test_merchant_performance_task_rejects_missing_or_invalid_scope_context():
    backend = NousHermesBackend(enabled=True, base_url="http://hermes:8642/v1", api_key="private")
    with pytest.raises(ValueError, match="MERCHANT_CAPABILITY_REQUIRED"):
        backend.execute(MERCHANT_ANALYTICS_TASK_TYPE, {"request": "Analyse"}, make_budget())
    with pytest.raises(ValueError, match="MERCHANT_PERIOD_INVALID"):
        backend.execute(
            MERCHANT_ANALYTICS_TASK_TYPE,
            {"request": "Analyse", "context": {"merchant_capability": "v1." + "a" * 72, "period_days": 30}},
            make_budget(),
        )


def test_live_tool_surface_mismatch_blocks_inference_request():
    inference_calls = []

    def handler(request):
        if request.url.path.endswith("/toolsets"):
            payload = approved_toolset()
            payload["data"][0]["tools"].append("terminal")
            return httpx.Response(200, json=payload)
        inference_calls.append(request.url.path)
        return httpx.Response(200, json={
            "choices": [{"message": {"content": "should not run"}, "finish_reason": "stop"}],
        })

    client = httpx.Client(transport=httpx.MockTransport(handler))
    backend = NousHermesBackend(enabled=True, base_url="http://hermes:8642/v1", api_key="private", client=client)
    with pytest.raises(RuntimeError, match="NOUS_RUNTIME_TOOL_SURFACE_MISMATCH"):
        backend.execute(TASK_TYPE, {"request": "Check platform health"}, make_budget())
    assert inference_calls == []


def test_rate_limit_and_server_errors_are_retryable():
    client = httpx.Client(transport=httpx.MockTransport(lambda request: httpx.Response(503)))
    backend = NousHermesBackend(enabled=True, base_url="http://hermes:8642/v1", api_key="private", client=client)
    with pytest.raises(TransientBackendError):
        backend.execute(TASK_TYPE, {"request": "Check platform health"}, make_budget())


def test_auth_errors_are_safe_and_do_not_echo_provider_body():
    client = httpx.Client(transport=httpx.MockTransport(with_toolset(lambda request: httpx.Response(401, text="secret response"))))
    backend = NousHermesBackend(enabled=True, base_url="http://hermes:8642/v1", api_key="private", client=client)
    with pytest.raises(RuntimeError, match="NOUS_RUNTIME_REJECTED_HTTP_401") as error:
        backend.execute(TASK_TYPE, {"request": "Check platform health"}, make_budget())
    assert "secret response" not in str(error.value)


def test_invalid_request_text_is_rejected():
    backend = NousHermesBackend(enabled=True, base_url="http://hermes:8642/v1", api_key="private")
    with pytest.raises(ValueError, match="PLATFORM_OPERATION_REQUEST_INVALID"):
        backend.execute(TASK_TYPE, {"request": "x" * 4001}, make_budget())


def test_provider_idempotency_key_is_stable_for_task_retries_and_not_sent_to_model():
    keys = []
    bodies = []

    def handler(request):
        keys.append(request.headers["idempotency-key"])
        bodies.append(request.read().decode())
        return httpx.Response(200, json={
            "choices": [{"message": {"content": "Mudaala is operational."}, "finish_reason": "stop"}],
            "usage": {"total_tokens": 12},
        })

    client = httpx.Client(transport=httpx.MockTransport(with_toolset(handler)))
    backend = NousHermesBackend(enabled=True, base_url="http://hermes:8642/v1", api_key="private", client=client)

    for task_id in ("task-1111111111111111", "task-1111111111111111", "task-2222222222222222"):
        backend.execute(
            TASK_TYPE,
            {"request": "Check platform health", "__hermes_task_id": task_id},
            make_budget(),
        )

    assert keys[0] == keys[1]
    assert keys[0] != keys[2]
    assert all("__hermes_task_id" not in body for body in bodies)


def test_agent_error_finish_reason_is_not_reported_as_success():
    client = httpx.Client(transport=httpx.MockTransport(with_toolset(lambda request: httpx.Response(200, json={
        "choices": [{"message": {"content": "failed"}, "finish_reason": "error"}],
    }))))
    backend = NousHermesBackend(enabled=True, base_url="http://hermes:8642/v1", api_key="private", client=client)
    with pytest.raises(RuntimeError, match="NOUS_RUNTIME_AGENT_ERROR"):
        backend.execute(TASK_TYPE, {"request": "Check platform health"}, make_budget())


def test_agent_cancelled_finish_reason_is_a_task_cancellation():
    client = httpx.Client(transport=httpx.MockTransport(with_toolset(lambda request: httpx.Response(200, json={
        "choices": [{"message": {"content": ""}, "finish_reason": "cancelled"}],
    }))))
    backend = NousHermesBackend(enabled=True, base_url="http://hermes:8642/v1", api_key="private", client=client)
    with pytest.raises(TaskCancelledCooperative, match="NOUS_RUNTIME_CANCELLED"):
        backend.execute(TASK_TYPE, {"request": "Check platform health"}, make_budget())


def test_nous_request_timeout_is_capped_by_remaining_task_budget():
    observed = {}

    def handler(request):
        observed.update(request.extensions.get("timeout", {}))
        return httpx.Response(200, json={
            "choices": [{"message": {"content": "Mudaala is operational."}, "finish_reason": "stop"}],
            "usage": {"total_tokens": 12},
        })

    client = httpx.Client(transport=httpx.MockTransport(with_toolset(handler)))
    backend = NousHermesBackend(
        enabled=True,
        base_url="http://hermes:8642/v1",
        api_key="private",
        timeout_seconds=120,
        client=client,
    )
    budget = BudgetState(max_steps=4, max_seconds=7, max_tool_calls=3, max_model_tokens=128)
    backend.execute(TASK_TYPE, {"request": "Check platform health"}, budget)

    assert observed
    assert 0 < observed["read"] <= 7


def test_supplier_restock_task_uses_only_retailer_scoped_tool_and_redacts_capability():
    seen = {}
    capability = "v1." + "r" * 72

    def handler(request):
        seen["body"] = request.read().decode()
        return httpx.Response(200, json={
            "choices": [{
                "message": {"content": "Two of your tracked products need review. " + capability},
                "finish_reason": "stop",
            }],
            "usage": {"total_tokens": 64},
        })

    client = httpx.Client(transport=httpx.MockTransport(with_toolset(handler)))
    backend = NousHermesBackend(enabled=True, base_url="http://hermes:8642/v1", api_key="private", client=client)
    result = backend.execute(
        SUPPLIER_RESTOCK_TASK_TYPE,
        {
            "request": "Review my suppliers and stock",
            "context": {"supplier_restock_capability": capability},
        },
        make_budget(),
    )

    body = json.loads(seen["body"])
    user_payload = json.loads(body["messages"][1]["content"])
    assert user_payload["policy"]["allowed_tools"] == ["get_my_supplier_restock_context"]
    assert user_payload["context"]["supplier_restock_capability"] == capability
    assert result.summary == "Two of your tracked products need review. [redacted]"
    assert capability not in result.summary


def test_supplier_restock_task_rejects_missing_or_invalid_capability():
    backend = NousHermesBackend(enabled=True, base_url="http://hermes:8642/v1", api_key="private")
    with pytest.raises(ValueError, match="SUPPLIER_RESTOCK_CAPABILITY_REQUIRED"):
        backend.execute(SUPPLIER_RESTOCK_TASK_TYPE, {"request": "Review restocking"}, make_budget())
    with pytest.raises(ValueError, match="SUPPLIER_RESTOCK_CAPABILITY_REQUIRED"):
        backend.execute(
            SUPPLIER_RESTOCK_TASK_TYPE,
            {"request": "Review restocking", "context": {"supplier_restock_capability": "short"}},
            make_budget(),
        )
