#!/bin/sh
set -eu
: "${API_SERVER_KEY:?API_SERVER_KEY must be set}"
[ "${#API_SERVER_KEY}" -ge 8 ] || { echo "API_SERVER_KEY must be at least 8 characters" >&2; exit 1; }
: "${MUDAALA_MCP_URL:?MUDAALA_MCP_URL must be set}"
: "${MUDAALA_MCP_TOKEN:?MUDAALA_MCP_TOKEN must be set}"
HERMES_HOME="${HERMES_HOME:-/root/.hermes}"
mkdir -p "$HERMES_HOME"

# Merge only Mudaala's server policy; preserve existing provider/model setup.
python - <<'PY'
import os
from pathlib import Path
import yaml

home = Path(os.environ.get("HERMES_HOME", "/root/.hermes"))
path = home / "config.yaml"
config = yaml.safe_load(path.read_text(encoding="utf-8")) if path.exists() else {}
if not isinstance(config, dict):
    raise SystemExit("Hermes config must be a YAML object")
config.setdefault("mcp_servers", {})["mudaala"] = {
    "url": os.environ["MUDAALA_MCP_URL"],
    "headers": {"Authorization": "Bearer " + os.environ["MUDAALA_MCP_TOKEN"]},
    "enabled": True,
    "timeout": 20,
    "connect_timeout": 10,
    "trust": "untrusted",
    "tools": {
        "include": ["get_platform_health", "get_platform_overview"],
        "resources": False,
        "prompts": False,
    },
}
# The API server defaults to powerful built-in tools. An explicit platform
# list containing only this MCP server selects no shell, filesystem, browser,
# web, memory or other built-in toolsets for the API-facing Hermes process.
config.setdefault("platform_toolsets", {})["hermes-api-server"] = ["mudaala"]
config.setdefault("agent", {})["max_turns"] = 4
path.write_text(yaml.safe_dump(config, sort_keys=False), encoding="utf-8")
PY

export API_SERVER_ENABLED=true
export API_SERVER_HOST="${API_SERVER_HOST:-0.0.0.0}"
export API_SERVER_PORT="${API_SERVER_PORT:-8642}"
exec hermes gateway
