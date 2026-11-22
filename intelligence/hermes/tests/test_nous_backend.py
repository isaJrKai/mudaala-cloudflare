import httpx
import pytest

from hermes.budget import BudgetState
from hermes.contracts import BudgetExceeded
from hermes.nous_backend import NousHermesBackend, TASK_TYPE, TransientBackendError


def make_budget(tokens=128):
    return BudgetState(max_steps=4, max_seconds=30, max_tool_calls=3, max_model_tokens=tokens)


def test_runtime_is_disabled_by_default(monkeypatch):
    monkeypatch.delenv("NOUS_HERMES_ENABLED", raising=False)
    monkeypatch.delenv("NOUS_HERMES_API_URL", raising=False)
    monkeypatch.delenv("NOUS_HERMES_API_KEY", raising=False)
    assert not NousHermesBackend.from_environment().handles(TASK_TYPE)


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

    client = httpx.Client(transport=httpx.MockTransport(handler))
    backend = NousHermesBackend(enabled=True, base_url="http://hermes:8642/v1", api_key="private", client=client)
    result = backend.execute(TASK_TYPE, {"request": "Check platform health"}, make_budget())
    assert seen["url"] == "http://hermes:8642/v1/chat/completions"
    assert seen["auth"] == "Bearer private"
    assert '"max_tokens":128' in seen["body"]
    assert result.summary == "Mudaala is operational."
    assert result.model_tokens_used == 73
    assert result.confidence is None


def test_rate_limit_and_server_errors_are_retryable():
    client = httpx.Client(transport=httpx.MockTransport(lambda request: httpx.Response(503)))
    backend = NousHermesBackend(enabled=True, base_url="http://hermes:8642/v1", api_key="private", client=client)
    with pytest.raises(TransientBackendError):
        backend.execute(TASK_TYPE, {"request": "Check platform health"}, make_budget())


def test_auth_errors_are_safe_and_do_not_echo_provider_body():
    client = httpx.Client(transport=httpx.MockTransport(lambda request: httpx.Response(401, text="secret response")))
    backend = NousHermesBackend(enabled=True, base_url="http://hermes:8642/v1", api_key="private", client=client)
    with pytest.raises(RuntimeError, match="NOUS_RUNTIME_REJECTED_HTTP_401") as error:
        backend.execute(TASK_TYPE, {"request": "Check platform health"}, make_budget())
    assert "secret response" not in str(error.value)


def test_invalid_request_text_is_rejected():
    backend = NousHermesBackend(enabled=True, base_url="http://hermes:8642/v1", api_key="private")
    with pytest.raises(ValueError, match="PLATFORM_OPERATION_REQUEST_INVALID"):
        backend.execute(TASK_TYPE, {"request": "x" * 4001}, make_budget())
