# 02 — End-to-End Commerce Workflows

This document follows business activity through the current system. It distinguishes an implemented record transition from a complete real-world commercial lifecycle.

## Workflow A — Merchant supply to buyer discovery and growth

1. A person creates an account and a shop/business profile.
2. The merchant publishes a listing through the shared publication service.
3. The listing is validated for ownership, content, contact details, location, expiry and publication limits.
4. A buyer discovers it through product search, Browse or shop discovery.
5. Mudaala records available engagement signals such as views, calls, WhatsApp clicks and shares.
6. A buyer can save a product, save a search, follow a shop or express an interest in a category.
7. Shop search can record normalized word-level demand aggregates, including zero-result searches, without retaining the original phrase or buyer identity.
8. Merchant Insights and Growth Coach can use relevant shop facts to suggest an action.

**Depth issue:** buyer signals are stored across several features but are not yet a fully connected buyer discovery profile. Search demand and merchant insight are more developed than individualized buyer recommendations and follow-based activity.

## Workflow B — Buyer interest to commercial evidence

1. Buyer finds a public listing.
2. Buyer creates an enquiry, optionally including a multi-product basket snapshot.
3. The enquiry is associated with the merchant and product, and a conversation/message record is created.
4. The seller and buyer communicate through the existing Conversations experience.
5. Merchant records a completed sale against operational business products.
6. If tracked, stock is decremented and corresponding stock movements are written in the same transaction as the sale.
7. The sale can be linked to its originating enquiry.
8. The merchant can request independent buyer confirmation through a supported reachable channel.
9. Seller insights aggregate recorded sales, buyer-confirmed sales, conversation conversion and repeat-purchase measures.
10. If a qualifying affiliate referral was attached to the enquiry, the exact sale can be linked to the affiliate conversion lifecycle.

**Good system design:** the code distinguishes contact clicks, enquiries, seller-recorded sales, buyer confirmation and payment processing. These are not treated as equivalent events.

**Current boundary:** Mudaala records evidence about a trade; it does not generally process the buyer's payment or manage end-to-end delivery, fulfilment and returns.

## Workflow C — Merchant product and stock operations

1. Merchant creates an operational `BusinessProduct` with selling price, optional cost, opening stock and reorder threshold.
2. The product may link to a public `Listing`.
3. Stock additions, removals and corrections are recorded as movements.
4. A recorded sale can atomically reduce tracked stock.
5. The merchant can inspect stock movement history and low-stock products.
6. A dashboard combines business-product and sales/engagement aggregates.

**Depth issue:** the operational stock record and the public listing have separate availability fields and different identities. Updating stock does not automatically prove that every public channel is showing the correct availability. The system needs an explicit source-of-truth contract, not an assumption that a quantity and a listing status are interchangeable.

## Workflow D — Wholesale relationship

1. Supplier publishes a wholesale programme and offer details.
2. Retailer discovers the programme and submits an application.
3. Supplier reviews the application, requests information or conditionally approves product access.
4. Supplier issues an offer with a saved terms snapshot.
5. Retailer explicitly accepts the specified terms version.
6. A partnership state and conversation history are maintained.
7. Notifications direct each party to the relevant application or partnership workflow.

**Good system design:** public discovery does not expose private wholesale prices; acceptance is explicit; the accepted snapshot is protected from silent future edits.

**Current boundary:** this is primarily a relationship and terms workflow. The documented future business operating system describes canonical B2B trade transactions, but current code does not establish the complete purchase-order → dispatch → receipt → shortage/return → reconciliation lifecycle.

## Workflow E — Physical shop to digital enquiry

1. Merchant creates an NFC/QR shop tag.
2. Buyer taps/scans and reaches the shop.
3. Tag source is carried through same-shop product navigation.
4. An in-app enquiry can include the source tag code.
5. Server validates that the tag is active and belongs to the merchant who owns the listing.
6. Merchant can inspect tag-linked enquiry and recorded-sale aggregates.

This is a useful bridge between a physical merchant presence and online commerce. It is not universal attribution: general walk-ins, phone calls, WhatsApp enquiries and unlinked sales are not automatically tied to a tag.

## Workflow F — Publishing through external channels

### Telegram

The Telegram bot reuses Mudaala identity, listing, photo and enquiry services for supported operations. The assistant can guide a linked merchant and use deterministic command paths for privileged actions. It does not receive unrestricted database or arbitrary write authority from the language model.

The Telegram intelligence intake foundation can collect bounded, encrypted, owner-bound evidence for later review. It does not itself verify facts or automatically create a shop.

### WhatsApp

The inspected WhatsApp webhook foundation verifies the Meta challenge and signed inbound request, bounds the body and deduplicates message IDs. The repository readiness document states merchant linking, media retrieval, product drafting and publishing are later stages. Do not describe the WhatsApp merchant assistant as operationally complete.

## Workflow G — Notifications and scheduled work

- Listing publication can trigger saved-search matching and new-match notifications.
- Enquiries and wholesale application transitions create relevant notifications.
- Notifications have read, dismiss, archive, completion and snooze lifecycle state.
- Push delivery claims a notification with a lease and retries delivery within a bounded policy.
- Scheduled Growth Coach work handles due snoozes, retries and merchant recommendation generation.
- A separate sweep handles listing expiry, price snapshots, pending enquiry delivery retries and expired Telegram intake cleanup.

**Depth issue:** the delivery engine is more mature than the buyer-side relevance model. A reliable delivery mechanism does not, by itself, prove that an alert is timely or useful.

## Workflow conclusion

Mudaala's strongest current chain is:

`Discover → Enquiry → Conversation → Recorded Sale → Buyer Confirmation → Merchant Insight`

The largest gaps are continuity across product identity, buyer personalization, real-world order/fulfilment evidence and business-level ownership. Those are system problems, not missing screens.
