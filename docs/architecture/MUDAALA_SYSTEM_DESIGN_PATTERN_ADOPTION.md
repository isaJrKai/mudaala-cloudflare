# Mudaala system-design pattern adoption register

**Baseline:** 18 December 2026  
**Scope:** Current Mudaala repository and read-only production PostgreSQL inspection.  
**Purpose:** Translate generic system-design advice into decisions for Mudaala. This is an adoption register, not a checklist that requires all 99 patterns to be implemented.

## Decision rule

A pattern is adopted only when it solves a demonstrated Mudaala problem. Managed platform capabilities count only within their actual boundary; they do not prove end-to-end resilience. Every new infrastructure component must have a workload trigger, operational owner, fallback, security boundary, test and cost justification.

Mudaala remains a modular monolith: Next.js App Router and TypeScript on Cloudflare Workers, PostgreSQL on Supabase through Prisma and Hyperdrive, Supabase Storage for media, and Cloudflare Durable Objects for shared rate limiting.

## What is already established

The following patterns have direct evidence in the repository or live database:

| Pattern numbers | Current Mudaala implementation |
|---|---|
| 1, 10, 80 | Cloudflare-managed DNS, global edge/CDN delivery and static-asset caching in front of the canonical domain. This does not make dynamic database-backed API responses safe to cache automatically. |
| 2, 57 | Resource-oriented Next.js API routes with server-side validation, including Zod contracts. API-contract versioning and a generated public OpenAPI surface are not universal. |
| 3, 20 | PostgreSQL indexes. Production inspection found 302 public indexes; live advisors are used to identify missing and potentially unused indexes. |
| 11, 41 | PostgreSQL is the durable source of truth. SQL/relational modelling fits ownership, catalogue, inventory and commercial records. |
| 18, 38 | JSON/HTTP and Prisma provide serialization and deserialization at application boundaries; inputs are validated before domain use. |
| 30 | Secrets are managed through Cloudflare Worker secrets and GitHub Actions secrets rather than committed application configuration. |
| 51 | Authentication exists through server-side sessions and linked identity providers. |
| 52 | Idempotency keys, uniqueness constraints and request fingerprints protect sale, stock, enquiry and task operations against retries. |
| 63 | Authorization is enforced in server-side ownership checks and PostgreSQL RLS. All 75 inspected public tables had RLS enabled. |
| 66 | ACID transactions protect multi-record commercial changes, including sale, sale items, stock updates and stock movements. |
| 72 | Shared Cloudflare Durable Object rate limiting is the production abuse-control authority. |
| 74 | Cloudflare Hyperdrive is the production database connectivity/pooling layer; Prisma clients are request-scoped with a bounded local pool and connection-acquisition timeout. |
| 96, 99 | The current product is a modular monolith with conventional client-server boundaries, not a fleet of independently deployed microservices. |

## Present in part; requires stronger verification or operational evidence

These are not blank-slate features. The basic mechanism exists in some places, but the complete guarantee is not yet demonstrated:

| Pattern numbers | Current position and next requirement |
|---|---|
| 5 | Role and ownership checks exist, including privileged administrator controls and merchant ownership. A complete multi-user business membership/branch RBAC model is not yet the general ownership model. |
| 7, 29, 34, 47 | CDN/static delivery and framework caching can reduce repeated reads. A single policy for data-cache keys, freshness, invalidation, stampede coalescing and warming is not established. Add it only for measured hot reads. |
| 12, 13 | Database-provider replication, TLS and at-rest encryption are provider/security concerns; selected application secrets are encrypted and session credentials are hashed. Verify actual HA/failover settings and each sensitive-data boundary rather than assuming every field has application-level encryption. |
| 14, 15, 16, 17, 19 | Workers and Cloudflare provide managed edge distribution and elastic request execution. Database capacity, overload shedding, isolation and end-to-end fault tolerance still require load and failure testing. |
| 22 | Correlation/request IDs are not yet confirmed as consistently propagated from edge request through application logs, database work and async tasks. |
| 31 | The current browser product is predominantly same-origin; a dedicated cross-origin CORS allowlist was not confirmed. Add strict origin allowlists only when trusted external browser clients require cross-origin calls. |
| 23, 45, 82 | Durable workflow-task records, leases, retries, notification delivery state and scheduled work provide asynchronous/batch foundations. This is not a general-purpose Pub/Sub platform or independent high-throughput queue. |
| 24, 27, 48 | The database adapter has a five-second connection-acquisition timeout; task payloads are bounded. Apply timeouts and payload budgets consistently to external calls and expensive endpoints. Compression is largely platform-managed and should be measured on actual response paths. |
| 28 | The recovery standard calls for object checksums and manifests. A dated isolated database-and-object-storage restore drill is still the evidence required. |
| 33, 37, 40, 43, 55, 85, 90 | Product analytics, health checks, CI/deployment checks and incident-response documentation exist. They do not yet constitute a complete SLO/alerting/observability programme with measured p95/p99 latency, error budgets, actionable alerts and approved recovery objectives. |
| 39 | Query/index foundations are present, but live advisor findings and real query plans should determine tuning. Do not optimize based only on generic index advice. |
| 42, 86 | Cloudflare Worker versions, compatibility-asset deployment and rollback checks improve release safety. This is not evidence of a full canary or blue-green process with health-based percentage promotion. |
| 46 | Feature flags and environment-controlled capability gates exist. New high-risk capabilities should retain a clear kill switch. |
| 56, 71, 93 | Cloudflare routing and the Next.js server/API boundary provide routing and backend-for-frontend behaviour. A separate service registry or API-gateway fleet is not necessary. |
| 58, 69, 91, 92, 98 | The workflow engine uses bounded claims, leases, retry delays, attempt limits and terminal failure states. This provides some backpressure and worker coordination; there is no general dedicated dead-letter service or separate leader-election system. |
| 79 | Listing search currently uses case-insensitive substring matching; live inspection found no GIN/GiST full-text index. Adopt PostgreSQL full-text search only after search relevance and latency benchmarks justify it, with language/tokenization tests for local catalogue terms. |
| 59, 61, 67, 83, 89, 95 | Snapshot records, immutable task/audit events, aggregate analytics and scheduled workflows provide parts of an event/data pipeline. Mudaala is not globally event-sourced; PostgreSQL domain records remain authoritative. Analytics and derived data can be eventually consistent where the user-facing contract allows it. |
| 62, 70, 73, 76, 87 | Consistency, bulkheads, circuit breakers, tracing and high availability need explicit failure-mode evidence. The architecture has useful boundaries, but should not claim these properties without tests and telemetry. |

## Defer until a measurable trigger exists

| Pattern numbers | Trigger before adoption |
|---|---|
| 6 — WebRTC | No peer-to-peer video-call requirement exists in the current marketplace. Revisit only if live buyer/merchant calls become an explicit product capability. |
| 4 — GraphQL | Multiple materially different clients repeatedly overfetch through REST and a measured GraphQL layer is worth its authorization and caching complexity. REST remains the default. |
| 8 — Pub/Sub | Two or more independent consumers need durable event fan-out, replay, consumer isolation and backlog handling. |
| 9 — Partitioning | Large tables show measurable vacuum, retention, index or query-planning pressure that partitioning actually solves. |
| 21, 25, 32, 49, 60, 65, 68, 77 | Data lake, ETL, MapReduce, HyperLogLog, stream processing, materialized views, time-series database and data warehouse are analytical choices. Add them only when PostgreSQL aggregates and scheduled jobs no longer meet defined freshness, cost or latency requirements. |
| 26 — Sharding | A measured single PostgreSQL primary plus vertical scaling, query/index work, pooling and read replicas cannot meet the workload. |
| 35 — Merkle trees | A migration or replication workload becomes large enough that incremental set reconciliation is needed beyond row-level checksums and counts. |
| 36 — SSO | Multiple separately operated Mudaala applications need one shared identity and session authority. Google sign-in alone is not enterprise SSO. |
| 44 — WebSockets | A product requirement genuinely needs persistent bidirectional sessions, such as collaborative editing or live presence. Push notifications and ordinary HTTP are sufficient for current commerce journeys. |
| 50 — gRPC | Independent internal services need typed, high-volume service-to-service communication and HTTP/JSON overhead is measured as a bottleneck. |
| 53, 54 — Erasure coding and LSM trees | These are storage-engine/provider-level decisions, not application features. Use managed storage/database capabilities unless Mudaala operates its own storage engine. |
| 64 — Vector database | Semantic retrieval has a proven buyer/merchant use case and benchmarked relevance improvement. Do not create a second catalogue or identity store for embeddings. |
| 75 — BASE | Consider eventual consistency only for derived/non-authoritative views. Never relax transactional guarantees for stock, sale identity, ownership, permissions or payment state. |
| 78 — Strangler Fig | A legacy subsystem is actually being replaced incrementally. Do not manufacture a migration project without a legacy boundary. |
| 81 — Microservices | A domain needs independent deployment/scaling, team ownership or isolation that cannot be achieved safely inside the modular monolith. |
| 84 — Bloom filters | A measured membership-check workload justifies approximate, memory-efficient prechecks with a correct database fallback. |
| 88 — Consensus | Database and Cloudflare infrastructure already handle distributed coordination. Do not implement a home-grown consensus protocol in the application. |
| 94, 97 — Sidecars and service mesh | There are multiple independently deployed services with enough cross-service traffic and policy needs to justify the extra operating surface. |

## Immediate implementation from the live audit

The production database advisors reported:

- Two RLS policies on `WorkflowTask` and `WorkflowTaskEvent` re-evaluating transaction-local settings for every candidate row.
- Two missing foreign-key indexes: `WorkflowTask.submittedByUserId` and the composite `WorkflowTaskEvent(taskId, ownerUserId)`.
- 63 indexes reported as unused during the advisor's observation window. These are review candidates, not automatic deletion targets; low-traffic or newly released features can legitimately have indexes with no recorded use yet.

The focused remediation is an additive migration that:
1. Adds the two FK-covering indexes.
2. Wraps stable `current_setting()` policy lookups in scalar subqueries so PostgreSQL can evaluate them once per statement.
3. Preserves the same owner/worker visibility rules and direct-API deny policies.
4. Verifies both the schema-push and migration-first paths in disposable PostgreSQL CI.

No production DDL is run by this change. Production application remains subject to the repository's explicit backup, migration, deployment and post-deploy verification gates.

## Non-negotiable rules going forward

1. PostgreSQL remains the source of truth for ownership, catalogue, sales, stock, enquiries and policy state.
2. Never introduce a cache, queue, model, vector store or external provider as an authority for commercial facts.
3. Every retryable write must be idempotent or have an explicit reason why it cannot be.
4. Every schema change must be additive where possible, tested on disposable PostgreSQL, profiled against live schema/data, and paired with a recovery/containment strategy.
5. Never delete indexes solely because one advisor snapshot says they are unused.
6. Do not claim replication, high availability, canary rollout, SLO compliance or successful recovery until those properties have current operational evidence.
7. Add complexity only after metrics show that the simpler design is insufficient.
