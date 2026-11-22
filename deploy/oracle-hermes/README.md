# Mudaala Hermes on Oracle Cloud Always Free

This deploys the **real NousResearch Hermes Agent** and Mudaala's existing control-plane/MCP services as a staging environment. It does not move the Mudaala storefront off Cloudflare or move Mudaala's production database out of Supabase. The PostgreSQL instance in this deployment stores only Hermes task, nonce, receipt and audit data.

## 1. Oracle Always Free compute

Create one Oracle Cloud Infrastructure (OCI) compute VM in the tenancy's **home region**. Always Free compute must be provisioned in that home region. For Kampala, Johannesburg is the nearest currently live Oracle public region in Oracle's region catalogue; Kenya is listed as coming soon. If the OCI account's home region is different, use the home region shown in its console.

Use these settings:

- Shape: `VM.Standard.A1.Flex` (Arm / ARM64).
- OCPUs: **2**.
- Memory: **12 GB**.
- Image: Ubuntu 24.04 ARM64, marked Always Free eligible.
- Boot volume: 50 GB (counts against the shared 200 GB Always Free block-volume allowance).
- Public IPv4: assign one to the instance.
- SSH: upload your own public key; use key-only access.

Oracle's current Always Free allowance is 1,500 OCPU-hours and 9,000 GB-hours per month, equivalent to 2 OCPUs and 12 GB RAM continuously, plus 200 GB combined boot/block storage. A1 instances may be reclaimed if, over a 7-day period, CPU 95th-percentile utilization, network utilization, and (for A1) memory utilization are each below 20%. This is suitable for a cost-constrained staging runtime, **not a production availability guarantee**. Keep independent backups of data you cannot afford to lose.

Oracle documents the Always Free limits, home-region restriction and idle reclamation here:
https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm

If OCI reports "out of host capacity" for A1, try another availability domain in the home region or retry later. Do not select a paid shape to work around it.

## 2. Network security

Create a VCN with internet connectivity and a Network Security Group attached to the VM. Allow only:

| Direction | Protocol / port | Source |
|---|---|---|
| Ingress | TCP 22 (SSH) | Your current public IP /32 only |
| Ingress | TCP 80 | 0.0.0.0/0 (Caddy ACME challenge and redirect) |
| Ingress | TCP 443 | 0.0.0.0/0 (HTTPS) |
| Ingress | UDP 443 | 0.0.0.0/0 (HTTP/3, optional) |

Do **not** open 5432 (Postgres), 8100 (control plane), 8642 (Nous API), or 8765 (MCP). Those ports stay inside the Docker network. OCI network rules and the Ubuntu host firewall are separate layers; configure both.

On Ubuntu, after installing Docker, configure the host firewall with your current public IP substituted below:

```bash
sudo apt-get install -y ufw
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow from YOUR_PUBLIC_IP/32 to any port 22 proto tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw enable
```

Oracle security guidance: https://docs.oracle.com/en-us/iaas/Content/Security/Reference/compute_security.htm

## 3. Install Docker

SSH into the Ubuntu ARM64 instance and transfer this repository branch to it. For a private GitHub repository, use a read-only deploy key or upload an archive over SSH; do not paste a GitHub token into a command or commit it.

Run from the repository root:

```bash
chmod +x deploy/oracle-hermes/install-docker.sh
./deploy/oracle-hermes/install-docker.sh
```

Log out and back in after the script adds your user to the docker group.

## 4. Prepare secrets and endpoints

1. Copy `deploy/oracle-hermes/.env.example` to `deploy/oracle-hermes/.env`.
2. Generate each secret on the VM with `openssl rand -hex 32`; never commit the real `.env` file. Keep DB passwords hex-only so database URLs need no percent-encoding.
3. Set `HERMES_DOMAIN` to a DNS name you control and point its A record to the Oracle VM public IPv4. Caddy obtains and renews the HTTPS certificate automatically; ports 80/443 must be reachable for initial issuance.
4. Set `MUDAALA_HERMES_TOOL_API_URL` to a **staging-only** Mudaala origin whose branch includes the internal Hermes API routes and whose database contains synthetic/test data. Do not set it to `https://mudaala.store` for this first commissioning run.
5. Keep `NOUS_HERMES_ENABLED=false` until the provider key/OAuth setup, MCP reachability, HMAC identities and test app are ready. Enable it deliberately for staging only.

The `HERMES_CALLERS` JSON has one non-admin caller, `mudaala-app`. Its `secret_id` and `secret` must exactly match these Mudaala server-side variables:

- `HERMES_CONTROL_PLANE_ENABLED=true` (staging only)
- `HERMES_CONTROL_PLANE_URL=https://<HERMES_DOMAIN>`
- `HERMES_CONTROL_PLANE_CALLER_ID=mudaala-app`
- `HERMES_CONTROL_PLANE_SECRET_ID=mudaala-app-v1`
- `HERMES_CONTROL_PLANE_SECRET=<same secret as HERMES_CALLERS>`

The MCP bridge uses a separate identity. These values must match Mudaala staging's `MUDAALA_HERMES_TOOL_*` variables:

- `MUDAALA_HERMES_TOOL_CALLER_ID`
- `MUDAALA_HERMES_TOOL_SECRET_ID`
- `MUDAALA_HERMES_TOOL_SECRET`

The Mudaala test deployment must also have its capability-encryption secret and configured Durable Object replay guard. Do not reuse production secrets.

## 5. Model-provider credentials

`NOUS_HERMES_API_KEY` is **not** an LLM API key. It protects the NousResearch Agent API server. Hermes needs a separate configured inference provider (e.g. Nous Portal OAuth, OpenRouter, Anthropic, or another supported provider). Provider variables in Compose are passed only to the Nous Agent container.

Configure the provider/model in the persistent Hermes home at `/opt/data`. Hermes requires a model with at least 64K context for agentic tool calls. Model/API usage may incur charges independently of Oracle compute.

Provider guide:
https://github.com/NousResearch/hermes-agent/blob/main/website/docs/integrations/providers.md

## 6. Start and verify

Run from the repository root:

```bash
docker compose --env-file deploy/oracle-hermes/.env -f deploy/oracle-hermes/compose.yaml config --quiet
docker compose --env-file deploy/oracle-hermes/.env -f deploy/oracle-hermes/compose.yaml up -d --build
docker compose --env-file deploy/oracle-hermes/.env -f deploy/oracle-hermes/compose.yaml ps
```

Check the control plane (substitute your configured domain):

```bash
curl --fail https://hermes-staging.mudaala.store/healthz
curl --fail https://hermes-staging.mudaala.store/readyz
```

After enabling Nous and configuring its provider, verify the authenticated tool surface:

```bash
docker compose --env-file deploy/oracle-hermes/.env -f deploy/oracle-hermes/compose.yaml exec mudaala-hermes-control python -m hermes.verify_nous_runtime
```

This checks the live NousResearch API's enabled tool list but makes **no inference request**. A full synthetic supplier-restock test should only run after the Mudaala staging API and synthetic data are connected.

## 7. Persistent state and backups

Docker named volumes persist on the VM's boot volume across container rebuilds and reboots. They hold the Hermes task/audit database, Nous configuration and sessions, and Caddy certificates. They do not protect against loss or deletion of the VM/boot volume. Before major changes, create an OCI boot-volume backup or export a Postgres dump to a separate safe location.

Manual logical DB backup:

```bash
docker compose --env-file deploy/oracle-hermes/.env -f deploy/oracle-hermes/compose.yaml exec -T postgres pg_dump -U postgres -d hermes > hermes-backup.sql
```

## 8. Upgrade path

The same Compose layout can move to a paid A1 shape or another ARM VM later. The Mudaala client contract, service authentication, MCP boundaries, database schema, and persistent volumes remain the same. Increase VM resources only after observing CPU/memory and task latency; no redesign of Mudaala's commerce plane is required.
