# Discovery Decision Ledger

**Status:** Review-branch implementation; not deployed.  
**Scope:** Reconstructable, anonymous evidence for Browse retrieval, ranking, selection and observed card exposure.

## What is recorded

For each public listing search/Browse response, Mudaala may write one `DiscoveryDecision` containing:

- the public surface and strategy used (discovery ranking, text relevance with seller diversification, newest order, nearest order, or price order);
- a policy version;
- coarse filter context (page, page size, sort, type, category, district, unit and price bounds);
- whether a text search was present and how many normalized term groups it contained, but not the raw search phrase;
- the number of matched records, the candidate window size, selected count and selected listing IDs in display order;
- a bounded snapshot of candidate listing IDs, rank, score/reason breakdown or deterministic ordering evidence.

The browser sends the opaque decision ID with the existing impression/open signal. A separate append-only exposure row is written only when the decision exists, selected that listing and used the Browse surface. The existing Kampala-day exposure aggregate remains unchanged.

## Privacy boundaries

No buyer account, phone number, IP address, session ID, device ID, browser fingerprint, precise coordinates or raw query string is stored in the decision ledger. The decision context allowlists broad filters and booleans; it never accepts a raw query string or latitude/longitude. Candidate snapshots store listing references and ranking evidence, not listing titles, seller names, contact details or buyer data. Exposure positions remain coarse buckets.

A decision ID is an opaque server-created reference. The impression endpoint checks that it belongs to a stored Browse decision and that the listing was in that decision's selected slate before linking an exposure. Old clients without decision IDs continue using the existing aggregate-only path.

## Evidence semantics

- A decision records what the server considered and selected; it does not prove a card was rendered.
- An `IMPRESSION` is emitted only after at least half of a card is visible for one second. It is linked to the decision when verified by the server.
- An `OPEN` is a card-open action, not proof of an enquiry, contact or purchase.
- Daily exposure aggregates remain the source for current ranking input. The decision ledger is an audit/evaluation trail, not a new ranking signal.
- The ledger does not claim that a recommendation caused a sale. Sales and buyer confirmations remain separate evidence sources.

## Operational boundaries

Decision writes are best-effort: if the ledger is unavailable, the listing response still succeeds. Exposure linking is also best-effort and does not replace or block the existing aggregate exposure path. Candidate snapshots are capped at 500 records per decision. Decisions and linked exposures are retained for 90 days and pruned in bounded batches by the existing authenticated maintenance sweep. The tables are private to the application runtime and deny direct Supabase Data API access. The runtime role can select/insert decisions and delete them only through the authenticated maintenance sweep; exposure rows are insert-only and cascade with their parent decision.

## Not included in this phase

No buyer-level history, persistent buyer preference profile, online learning, bandit exploration, causal attribution, new merchant ranking boost, or change to ranking weights is introduced. The ledger first makes the current deterministic policy measurable and reconstructable.
