# 17 — Agent and Systems PR Reconciliation

**Review date:** 11 December 2026 (Africa/Kampala)  
**Repository:** `isaJrKai/mudaala-cloudflare`  
**Baseline:** `main` at `b9466a55c3d792b046fa50ce1735da1736340cf8`  
**Status:** Read-only branch and implementation reconciliation. Not merge or deployment approval.

## 1. Decision

Do not merge PR #345 and PR #379, or either stacked PR family, wholesale. Reconstruct one implementation branch from current `main` and selectively preserve tested components from both histories.

Mudaala is building connected business systems. Agents are optional operators that may help people use those systems; they are not the product, source of truth or replacement for business workflows. The application remains authoritative for identity, ownership, catalogue, stock, sales, supplier relationships, financial evidence, trust decisions and commercial state.

Port the tenant-scoped lifecycle correction from #343 before enabling any Hermes runtime. Rebuild application adapters against current route/component contracts. Keep production flags off and deployment work gated.

## 2. What current main actually contains

The current `main` tree has no `intelligence/` service directory. The earlier gateway, Python Hermes task control plane, Hermes Postgres task store and Nous runtime are not part of the current application runtime.

Current capabilities include:

- A Groq-backed Telegram support assistant with bounded history and limited, read-only shop context. It has no general live-catalogue, stock or commerce-write tools.
- Deterministic Telegram merchant commands and controlled workflows for supported account, listing and enquiry actions.
- A deterministic Merchant Growth Coach and notification scheduler.
- Encrypted, owner-bound Telegram intake drafts that collect text and media/location references. The intake does not yet download, transcribe, extract, verify or publish submitted materials.
- Image moderation within the existing media safety pipeline.
- Domain systems for identity, merchants, catalogue, discovery, buyer relationships, enquiries/conversations, sales evidence, inventory, wholesale relationships, analytics, notifications and trust/safety.

A passing test for one of these capabilities does not prove that the separate Nous Hermes runtime is deployed or operating.

Sources: [system inventory](./01-system-inventory.md), [end-to-end workflows](./02-end-to-end-workflows.md), [Telegram intake foundation](../../TELEGRAM_INTELLIGENCE_FOUNDATION.md), [Hermes application audit](../../HERMES_MUDAALA_INTEGRATION.md).

## 3. PR status at the reviewed heads

| PR | Scope | Recorded state | Finding |
|---|---|---|---|
| [#345](https://github.com/isaJrKai/mudaala-cloudflare/pull/345) | Contracts, deterministic modules, gateway, Python task control plane, jobs/outbox and architecture docs | Open draft; 117 files; 29 commits ahead and 219 behind current main; dirty merge state | Useful foundation, too stale to merge |
| [#343](https://github.com/isaJrKai/mudaala-cloudflare/pull/343) | Tenant-scoped task lifecycle correction stacked on #345 | Open; based on #345 | Preserve the security correction; cannot merge without its foundation |
| [#344](https://github.com/isaJrKai/mudaala-cloudflare/pull/344) | Merchant analytics and discovery adapters | Open draft; 36 files; stacked on #343 | Rebuild against current analytics/search routes and components |
| [#379](https://github.com/isaJrKai/mudaala-cloudflare/pull/379) | Nous runtime adapter, MCP bridge, platform/merchant read tools and app client | Open draft; 134 files; 139 commits ahead and 203 behind current main; dirty merge state | Best source for runtime integration, not a safe standalone base |
| [#384](https://github.com/isaJrKai/mudaala-cloudflare/pull/384) | Read-only supplier-restock analysis stacked on #379 | Open draft; 24 files | Preserve as a candidate first business workflow |
| [#386](https://github.com/isaJrKai/mudaala-cloudflare/pull/386) | Isolated Oracle/Docker staging template stacked on #384 | Open draft; 10 files | Template only; PR states no OCI resources were provisioned |

### Shared code and a material security difference

PR #345 and #379 touch **102 of the same 117/134 file paths**. A sample comparison found identical contract-envelope, module-registry and MCI-01 engine files. However, gateway authentication and Hermes server/Postgres-store files differ. The branches are divergent implementations, not a simple old/new pair.

The key example is task lifecycle ownership:

- #343 routes ordinary lifecycle saves through the restricted tenant connection, keeps `submitted_by` immutable and includes the expected owner in the update predicate.
- The inspected #379 Postgres store still routes `save()` through `self._infra`, writes `submitted_by` from the task record and predicates the update on task ID alone. Its comments describe owner context, but the code is not equivalent to #343's correction.

Do not accept the #379 runtime store as a complete security foundation until the #343 guarantees are ported and independently tested. Apply the same scrutiny to execution-result saves, cancellation races and every task lifecycle transition.

### Current-main drift

Both foundations were created from old history. #344 changes the seller analytics route and Business Insights panel; current main has since changed those integration points. #379 also changes Business Insights. The stacks additionally touch shared configuration such as `.env.example` and `package.json`.

A clean merge state on a downstream PR means only that it is compatible with its own unmerged base. It does not mean the PR can merge into current main.

## 4. Historical validation evidence

The following checks are historical exact-head results, not current-main acceptance:

- #343: TypeScript and Python checks passed.
- #344: TypeScript and Python checks passed.
- #345: TypeScript and Python checks passed; full validation failed at the Worker build because email-reset routes could not resolve `@/lib/email-auth`.
- #379: TypeScript and Python checks passed; full repository validation failed in the Business Insights browser journey when the page/browser context closed during a wait-for-response operation.
- #384 and #386: their recorded TypeScript and Python checks passed.

No submitted GitHub review approvals were present for #343, #345, #379 or #384 at inspection. The draft PRs also carry automated review-skipped notices. Fresh rebasing, independent review and full exact-head validation are still required.

## 5. Consolidation route

1. Start a fresh implementation branch from the then-current `main`. Do not merge the old stacks or force-update their branches.
2. Select one canonical contracts/gateway/task-control implementation. Port #343's owner-immutability and tenant-scoped lifecycle correction first.
3. Selectively reuse #379's Nous adapter, restricted MCP pattern and runtime isolation after code-level security review.
4. Rebuild #344's analytics/discovery app adapters against current main.
5. Rebuild #384's supplier-restock capability only after the task foundation is proven.
6. Treat #386 as a staging option, not deployment authority. Provision nothing until the service, secrets, monitoring, backups and recovery have an operator and explicit approval.

Keep all old PRs open and untouched until the reconstructed work is reviewed and the maintainer decides how to supersede them.

## Sources

- [Current main baseline](https://github.com/isaJrKai/mudaala-cloudflare/commit/b9466a55c3d792b046fa50ce1735da1736340cf8)
- [#343 lifecycle ownership correction](https://github.com/isaJrKai/mudaala-cloudflare/pull/343) · [#344 adapters](https://github.com/isaJrKai/mudaala-cloudflare/pull/344) · [#345 foundation](https://github.com/isaJrKai/mudaala-cloudflare/pull/345)
- [#379 Nous runtime](https://github.com/isaJrKai/mudaala-cloudflare/pull/379) · [#384 supplier restock](https://github.com/isaJrKai/mudaala-cloudflare/pull/384) · [#386 staging template](https://github.com/isaJrKai/mudaala-cloudflare/pull/386)
