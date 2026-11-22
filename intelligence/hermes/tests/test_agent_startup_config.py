import os
import subprocess
from pathlib import Path

import yaml


REPO_ROOT = Path(__file__).resolve().parents[3]
START_SCRIPT = REPO_ROOT / "intelligence" / "hermes-agent" / "start.sh"


def test_api_server_startup_is_restricted_to_the_private_mudaala_mcp(tmp_path):
    home = tmp_path / "hermes-home"
    home.mkdir()
    config_path = home / "config.yaml"
    config_path.write_text(
        yaml.safe_dump({
            "model": "provider/model-selected-by-operator",
            "mcp_servers": {
                "operator-existing": {
                    "url": "https://operator.example/mcp",
                    "enabled": True,
                },
            },
            "platform_toolsets": {
                "api_server": ["hermes-api-server", "operator-existing"],
                "discord": ["hermes-discord"],
            },
            "agent": {
                "max_turns": 18,
                "disabled_toolsets": ["browser"],
            },
        }),
        encoding="utf-8",
    )

    env = {
        **os.environ,
        "HERMES_HOME": str(home),
        "API_SERVER_KEY": "ci-only-api-server-key",
        "MUDAALA_MCP_URL": "http://mudaala-hermes-tools:8765/mcp",
        "MUDAALA_MCP_TOKEN": "ci-only-mcp-token",
    }
    subprocess.run(
        ["sh", str(START_SCRIPT)],
        check=True,
        capture_output=True,
        text=True,
        env=env,
    )

    config = yaml.safe_load(config_path.read_text(encoding="utf-8"))
    assert config["model"] == "provider/model-selected-by-operator"
    assert config["platform_toolsets"]["api_server"] == ["mudaala"]
    assert config["platform_toolsets"]["discord"] == ["hermes-discord"]
    assert "operator-existing" in config["mcp_servers"]
    assert config["mcp_servers"]["mudaala"] == {
        "url": "http://mudaala-hermes-tools:8765/mcp",
        "headers": {"Authorization": "Bearer ${MUDAALA_MCP_TOKEN}"},
        "enabled": True,
        "timeout": 20,
        "connect_timeout": 10,
        "trust": "untrusted",
        "tools": {
            "include": ["get_platform_health", "get_platform_overview", "get_my_merchant_performance", "get_my_supplier_restock_context"],
            "resources": False,
            "prompts": False,
        },
    }
    assert config["agent"]["max_turns"] == 4
    assert config["agent"]["disabled_toolsets"] == ["browser"]


def test_startup_fails_closed_when_toolset_configuration_is_malformed(tmp_path):
    home = tmp_path / "hermes-home"
    home.mkdir()
    config_path = home / "config.yaml"
    config_path.write_text("platform_toolsets: terminal\n", encoding="utf-8")
    env = {
        **os.environ,
        "HERMES_HOME": str(home),
        "API_SERVER_KEY": "ci-only-api-server-key",
        "MUDAALA_MCP_URL": "http://mudaala-hermes-tools:8765/mcp",
        "MUDAALA_MCP_TOKEN": "ci-only-mcp-token",
    }

    result = subprocess.run(
        ["sh", str(START_SCRIPT)],
        check=False,
        capture_output=True,
        text=True,
        env=env,
    )

    assert result.returncode != 0
    assert "platform_toolsets must be a YAML object" in result.stderr
