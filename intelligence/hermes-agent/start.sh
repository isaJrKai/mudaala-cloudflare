#!/bin/sh
set -eu
: "${API_SERVER_KEY:?API_SERVER_KEY must be set}"
[ "${#API_SERVER_KEY}" -ge 8 ] || { echo "API_SERVER_KEY must be at least 8 characters" >&2; exit 1; }
: "${MUDAALA_MCP_URL:?MUDAALA_MCP_URL must be set}"
: "${MUDAALA_MCP_TOKEN:?MUDAALA_MCP_TOKEN must be set}"
HERMES_HOME="${HERMES_HOME:-/opt/data}"
mkdir -p "$HERMES_HOME"

# Merge only Mudaala's server policy; preserve existing provider/model setup.
python - "$HERMES_HOME" <<'PY'
import os
import sys
from pathlib import Path
import yaml

# Use the exact directory created above and mounted as the runtime volume.
home = Path(sys.argv[1])
path = home / "config.yaml"
config = yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else {}
if not isinstance(config, dict):
    raise SystemExit("Hermes config must be a YAML object")
mcp_servers = config.setdefault("mcp_servers", {})
if not isinstance(mcp_servers, dict):
    raise SystemExit("Hermes mcp_servers must be a YAML object")
mcp_servers["mudaala"] = {
    "url": os.environ["MUDAALA_MCP_URL"],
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
# The API server defaults to powerful built-in tools. An explicit platform
# list containing only this MCP server selects no shell, filesystem, browser,
# web, memory or other built-in toolsets for the API-facing Hermes process.
platform_toolsets = config.setdefault("platform_toolsets", {})
if not isinstance(platform_toolsets, dict):
    raise SystemExit("Hermes platform_toolsets must be a YAML object")
# `api_server` is the upstream platform key; `hermes-api-server` is its
# default, unrestricted toolset name and must never be used as the config key.
platform_toolsets.pop("hermes-api-server", None)
platform_toolsets["api_server"] = ["mudaala"]
agent = config.setdefault("agent", {})
if not isinstance(agent, dict):
    raise SystemExit("Hermes agent config must be a YAML object")
agent["max_turns"] = 4
path.write_text(yaml.safe_dump(config, sort_keys=False), encoding="utf-8")
PY

# The upstream image starts `gateway run` through its original /init/s6 entrypoint.
# API_SERVER_* are supplied to that process by docker-compose.
