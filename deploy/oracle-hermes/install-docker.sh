#!/usr/bin/env bash
set -euo pipefail

if [[ "$(dpkg --print-architecture)" != "arm64" ]]; then
  echo "This Oracle Always Free A1 bootstrap expects Ubuntu ARM64 (arm64)." >&2
  exit 1
fi

if [[ ! -r /etc/os-release ]]; then
  echo "Cannot identify this Linux distribution." >&2
  exit 1
fi
. /etc/os-release

if [[ "${ID:-}" != "ubuntu" ]]; then
  echo "Use the Ubuntu 24.04 ARM64 image for this installation script." >&2
  exit 1
fi

SUDO=""
if [[ "$(id -u)" -ne 0 ]]; then SUDO="sudo"; fi

$SUDO apt-get update
$SUDO apt-get install -y ca-certificates curl git gnupg
$SUDO install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | $SUDO gpg --dearmor --yes -o /etc/apt/keyrings/docker.gpg
$SUDO chmod a+r /etc/apt/keyrings/docker.gpg
echo "deb [arch=arm64 signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" | $SUDO tee /etc/apt/sources.list.d/docker.list >/dev/null
$SUDO apt-get update
$SUDO apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
$SUDO systemctl enable --now docker

TARGET_USER="${SUDO_USER:-${USER}}"
$SUDO usermod -aG docker "$TARGET_USER"
echo "Docker Engine and Compose plugin installed. Log out and back in for docker-group access."
