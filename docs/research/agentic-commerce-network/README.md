# Mudaala Agentic Commerce Network — Research Package

**Research date:** 2026-12-26  
**Branch:** `research/agentic-commerce-network-2026-12-26`  
**Repository:** [isaJrKai/mudaala-cloudflare](https://github.com/isaJrKai/mudaala-cloudflare)  
**Status:** Research and proposed architecture only. No production code, schema, secrets, integrations or deployments changed.

## Purpose

Translate Mudaala's direction into a research-backed operating architecture:

- Every buyer receives a context-aware customer representative that helps them discover, compare, purchase, receive and resolve purchases.
- Every merchant receives the capabilities of a much larger operating team: sales, customer care, merchandising, inventory, market research, pricing, marketing, order coordination, delivery coordination and finance.
- Independent rider/logistics partners receive fair, transparent work coordination.
- Mudaala coordinates the relationship and transaction across participants while preserving merchant ownership of stock and independent logistics.

This is an extension of Mudaala's chosen **Fully Coordinated Commerce** direction. It is not a decision to deploy a fleet of autonomous LLM agents or to change the current production product contract immediately.

## Documents

1. [Research findings and external evidence](./research-findings.md) — market patterns, case studies, technical standards, risks and lessons for Uganda-first commerce.
2. [Agentic commerce architecture and delivery roadmap](./architecture-and-roadmap.md) — customer and shop agent capabilities, memory, event contracts, notification decisioning, security, integration boundaries and phased implementation.

## Most important conclusions

1. **Model the customer as a changing state, not a permanent persona.** Intent, constraints and preferences vary by task and time. Keep observations, explicit statements and inferences separate, each with confidence, provenance and expiry.
2. **The shop needs an AI-enabled operating team, not ten chatbots.** Ten capabilities should share one shop context, permissions, workflow queue and business record.
3. **Customer and shop agents represent different principals.** The buyer agent advocates for the buyer; the shop agent advocates for the merchant. Mudaala mediates using verified facts, disclosed commercial rules and transaction permissions.
4. **Event-driven intelligence is the backbone.** Agent decisions should be triggered by verified domain events, not arbitrary schedules or prompt chains.
5. **Notifications are decisions.** Choose the best action, channel and time—or suppress contact—using relevance, urgency, consent, quiet hours, frequency caps and recent contact history.
6. **Do not confuse model output with business truth.** Inventory, payment, ownership, price, consent, dispatch and delivery status must come from authoritative systems and validated actions.
7. **Start with one shared intelligence foundation.** Avoid one database, agent runtime or model call per capability. Keep TypeScript/Postgres and the existing Cloudflare architecture until measured needs justify separation.
8. **Measure economic and human outcomes.** Merchant hours saved, incremental confirmed sales, buyer time-to-suitable-product, response time, delivery reliability, rider net earnings and cost-to-serve matter more than agent count.

## Repository baseline inspected

The research was grounded against the repository's current `main` branch files, including:

- `README.md`
- `docs/COMMERCE_INTELLIGENCE_ARCHITECTURE.md`
- `docs/COMMERCE_INTELLIGENCE_40_MODULES.md`
- `WHATSAPP_MERCHANT_ASSISTANT_PLAN.md`
- `prisma/schema.prisma`
- `wrangler.jsonc`
- `src/lib/notification-policy.ts`
- `src/lib/notification-links.ts`
- `src/lib/push-delivery.ts`

The README describes the live product as a digital shop identity and discovery/contact catalogue, not an in-app checkout marketplace. The schema already includes users, business profiles, listings, saved products/searches, enquiries/messages, notifications, push subscriptions, merchant growth events, shop/search daily aggregates, sales recorded by merchants, sale confirmations, stock movements, workflow tasks and task events. This is meaningful groundwork, but it is not proof of a complete order/payment/dispatch/returns lifecycle.

The current Wrangler configuration inspected declares the rate-limit Durable Object and a 15-minute cron; it does not declare a Cloudflare Queue binding. Existing `WorkflowTask` and `WorkflowTaskEvent` tables are a durable workflow foundation, but they are not themselves proof of queue-driven event processing. The current notification model has lifecycle/deduplication and push-delivery retry fields; the inspected push policy retries GROWTH/SOCIAL categories. Reuse these before proposing parallel notification infrastructure.

## Non-goals

- No claim that customer-specific AI agents currently exist in production.
- No claim that the WhatsApp assistant is fully live; its plan documents a limited secure webhook foundation and future linking/media/draft/publish slices.
- No immediate production checkout, payments, dispatch or refund activation.
- No autonomous pricing, refunds, account suspensions, payment movement or regulated-product decisions.
- No collection of sensitive traits, unrelated device history or opaque third-party personal profiles.
- No requirement to run ten separate AI models for every shop.

## Suggested review sequence

Read the findings first, then the architecture/roadmap. Treat every proposed data model, event and release phase as a design candidate requiring codebase/schema review, threat modelling, cost modelling and tests before implementation.
