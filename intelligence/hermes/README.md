# Mudaala Hermes — orchestration core (v0)

**Status:** Existing control plane, durable task storage and a bounded NousResearch Hermes Agent adapter are implemented on the integration branch. The real Nous runtime is containerised separately and receives only four read-only Mudaala MCP tools. Runtime, MCP bridge and app client remain disabled/unprovisioned by default; no production deployment or live agent call has been verified.

## What Hermes is here (and is not)

Hermes is the intelligence plane's orchestration layer (master plan §5.1.D): it routes bounded tasks to governed skills, enforces budgets, writes an audit trail, and produces **recommendations only** — it never mutates commerce records, sends notifications, issues verifications, or spends money.

What v0 provides:

- **Skill governance** (`hermes/skills.py`): skills live in Git (`skills/msk-*/manifest.json` + `SKILL.md`), must declare allowed tools AND forbidden actions (fail-closed), and only `active` skills are routable.
- **Budget enforcement** (`hermes/budget.py`): step/tool/time caps and a separate bounded model-output-token allowance. Model execution defaults to zero tokens and is used only when a task explicitly opts in.
- **NousResearch runtime** (`hermes/nous_backend.py`): `RuntimeBackend` preserves deterministic handlers and delegates only explicitly governed platform, merchant-performance and supplier-restock tasks to the separately hosted, pinned NousResearch Hermes Agent API. It is the actual agent runtime, not a second Mudaala agent.
- **Router** (`hermes/router.py`): the governance sequence — skill status → task-type declaration → backend handler → budget → audit. Refusal is normal, audited behaviour.
- **Audit** (`hermes/budget.py` + `hermes/postgres_store.py`): with `HERMES_DATABASE_URL` set, audit entries land in the durable `intelligence.hermes_audit` table — append-only AT THE DATABASE LAYER for application roles (SELECT+INSERT grants only, migration 005), so admin actions survive restarts and cannot be rewritten by the app. Entries carry task/skill/actor/outcome metadata, never payload contents. Without the variable the audit trail is in-memory only and the ephemeral mode is announced on `/version`.
- **Service authentication** (`hermes/auth.py`): HMAC service-to-service auth mirroring the gateway scheme; caller identity is derived ONLY from the verified signature (client-supplied `submitted_by` is rejected), nonces are replay-protected and caller-scoped, headers are format-checked and never echoed.
- **Task ownership (tenant boundary)**: every task record carries its verified owner; reads, updates, cancellation and listing are owner-scoped, cross-owner access is a 404 indistinguishable from a missing task, and administrative operations are a separate explicit capability (`admin: true`), audited.
- **Runtime validation** (`hermes/validation.py`): payload bounds (≤16 KiB UTF-8 bytes, depth ≤6, ≤200 values, strings ≤2000 chars), strict task/trace id validation — no reliance on type annotations.
- **Task lifecycle** (`hermes/contracts.py`): SUBMITTED → VALIDATED → QUEUED → RUNNING → SUCCEEDED/FAILED/CANCELLED (+ REFUSED governance outcome, DEAD dead-letter), legal-transition table, execution receipts per attempt, failure classification (TRANSIENT retries with bounded backoff; PERMANENT dead-letters), cooperative cancellation, structured trace ids.
- **Durable storage, WIRED into the app** (`hermes/postgres_store.py` + `../jobs/migrations/`): `create_app()` resolves the storage stack from the environment — `HERMES_DATABASE_URL` wires `PostgresTaskStore` + `PostgresNonceStore` + `PostgresAuditLog` (a malformed URL or unreachable database FAILS STARTUP, never a silent fallback); without the variable Hermes still starts on memory stores with `memory-ephemeral` announced on `/version` (the commerce plane keeps working with or without Hermes). The store is atomic across replicas: idempotent create is a single `INSERT ... ON CONFLICT DO NOTHING` (a racing replica replays the winner instead of erroring), claims use FOR UPDATE SKIP LOCKED, and every tenant query runs in a transaction with `set_config('intelligence.owner', <verified caller>, is_local => true)` so the migration-003/005 RLS policies enforce the same boundary at the database layer — lifecycle saves carry the RECORD's owner context (round 3), so the synchronous path works on a restricted tenant connection with no admin URL. A separate infrastructure connection (`HERMES_ADMIN_DATABASE_URL`) carries worker claims, retention and admin reads under the `intelligence_admin` membership model; the store probes that connection's real capability at startup and **worker mode without an infrastructure-capable role fails startup** (never a silently idle worker) — see `../jobs/README.md`. Tests run against DISPOSABLE databases only (embedded-postgres / CI service containers) and include restricted-role RLS enforcement plus a full restricted-role create → execute → save → read lifecycle test.
- **Worker** (`hermes/worker.py`): claim/execute loop with recovery sweeps and graceful shutdown; the API can run tasks synchronously (default) or queue them for workers (`HERMES_WORKER_MODE=1`).
- **Registered skills** (`hermes/handlers.py`): the Increment-1 skills retain their deterministic handlers. `MSK-010` routes approved internal platform-operation tasks to Nous and declares its allowed and forbidden capabilities.

## Current skills

| Skill | Task types | Tools allowed | Purpose |
|---|---|---|---|
| MSK-001 Product & Policy Orientation | `ORIENT_PRODUCT_FACTS` | `read_mudaala_docs` | Grounded answers from approved docs; unknowns stay unknown |
| MSK-006 Search Relevance Evaluator | `RUN_SEARCH_RELEVANCE_EVAL` | `bun_run_eval` (one fixed command) | Run the offline benchmark, report metrics verbatim, no editorialising |
| MSK-010 Mudaala Platform Operations | `RUN_PLATFORM_OPERATION` | `get_platform_health`, `get_platform_overview` | Read-only internal platform health and aggregate activity through Nous Agent |
| MSK-011 Merchant Performance Analyst | `RUN_MERCHANT_PERFORMANCE_ANALYSIS` | `get_my_merchant_performance` | Owner-scoped MCI-27 merchant analytics through an encrypted, short-lived capability |
| MSK-012 Supplier Restock Advisor | `RUN_SUPPLIER_RESTOCK_ANALYSIS` | `get_my_supplier_restock_context` | Read-only comparison of the retailer's tracked stock with products and terms in accepted supplier partnerships |

## Running

```bash
pip install -r intelligence/hermes/requirements.txt -r intelligence/hermes/dev-requirements.txt   # pinned versions
python -m pytest intelligence/hermes/tests/             # 125 tests (PG suite uses the embedded disposable DB)
HERMES_TEST_DATABASE_URL=postgres://... python -m pytest intelligence/hermes/tests/test_storage_postgres.py
HERMES_DATABASE_URL=postgres://<app-role-url> HERMES_ADMIN_DATABASE_URL=postgres://<worker-role-url> \
  uvicorn hermes.server:app --port 8100                 # local; set HERMES_CALLERS to authenticate
```

Service auth uses the Hermes control-plane HMAC scheme — canonical
`callerId \n secretId \n METHOD \n /path \n timestampSeconds \n nonce \n sha256Hex(body)`
under the `x-hermes-*` header family. The caller registry is the
`HERMES_CALLERS` secret (JSON map: callerId → `{secret_id, secret, admin,
enabled}`); secrets are provisioned by the operator, never committed.

## Honest limitations

- Continuous availability (supervision, restart recovery under real hosting, alerting) is still unproven and is exactly what WS-3/WS-5 must demonstrate before any "always-on Hermes" claim. What IS proven by tests: task state survives store restarts (durable Postgres suite), stale-RUNNING recovery requeues after a simulated worker crash, and graceful shutdown finishes in-flight tasks.
- Timeout handling runs handlers in worker threads; Python cannot force-kill a thread, so a handler that ignores its budget keeps its thread busy until it finishes or the process recycles it — the TASK fails on time regardless (receipt records TIMEOUT).
- Query strings are intentionally outside the HMAC canonical string (path-only, mirroring the gateway ADR-0002); do not make authorisation decisions on query parameters alone.
- The Nous Agent adapter remains disabled until explicitly configured. The API server is isolated and its API-facing toolset is restricted to the Mudaala MCP connection; its only registered Mudaala tools are read-only.
- RLS on `intelligence.hermes_tasks` is enforced defense in depth, and the PG suite PROVES it with restricted roles: rows are invisible without (and with a wrong) `intelligence.owner` context, writes without context are rejected, the app role cannot drive worker/admin paths, and the audit table is append-only for app roles. Connecting as superuser/table-owner bypasses RLS BY DESIGN (FORCE RLS still binds the owner, never superusers) — deployments use the app role; see `../jobs/README.md` for the role model.
- Memory mode (`HERMES_DATABASE_URL` unset) keeps Hermes AVAILABLE but ephemeral: tasks, nonces and audit records are lost on restart. The mode is announced in logs and on `/version`; durable deployments set the variable.


## NousResearch runtime connection

- `hermes/nous_backend.py` sends bounded tasks to the actual NousResearch Hermes Agent API server; it does not implement another agent. Before every inference it verifies the live API-server toolset and refuses to prompt the model unless exactly the four approved Mudaala tools are enabled.
- `hermes/mcp_server.py` exposes `get_platform_health`, `get_platform_overview`, `get_my_merchant_performance` and `get_my_supplier_restock_context` over the private MCP endpoint. The merchant and supplier-restock tools accept only encrypted short-lived capabilities; neither accepts an owner, retailer or supplier id, phone or email.
- The Mudaala application endpoints under `/api/internal/hermes/*` authenticate a dedicated HMAC identity and return aggregate data only.
- The MCP bridge signs a fresh random nonce into every application-facing HMAC request; Mudaala verifies the nonce and atomically consumes it through the shared Durable Object replay guard. Replays and replay-guard outages fail closed.
- A signed-in merchant can start and poll their own analysis through `/api/hermes/merchant-performance`.
- A signed-in retailer can start and poll a read-only supplier restock review through `/api/hermes/supplier-restock`. The session-derived retailer id is encrypted into a short-lived purpose-bound capability; Mudaala filters to accepted, active/conditional partnerships, products inside their immutable accepted terms snapshots and completed required pre-order criteria. The tool returns the retailer's own tracked inventory only. No order, reservation, supplier message, notification, payment or stock change is possible in this increment. The session-derived owner is encrypted into a short-lived AES-256-GCM capability; the internal POST signature covers the exact body, and the route verifies both identities before loading that owner's daily analytics. Listing refs are pseudonymised and results contain aggregate evidence only.
- `intelligence/hermes-agent/start.sh` limits the API-server platform to the named Mudaala MCP server and sets MCP trust to untrusted. Do not add shell, file, browser or web toolsets to this API profile.
- `src/lib/hermes-client.ts` is the server-only Mudaala → control-plane client. Its feature flag defaults off.
- `docker-compose.hermes.yml` describes the private three-service runtime stack. No container port is published publicly.
- Nothing in this branch is deployed. Provision the dedicated database roles, HMAC identities and Nous/model credentials only after the release gates are cleared.
