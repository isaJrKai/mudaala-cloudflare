# Mudaala Capability Ownership Map

**Status:** Product architecture baseline for implementation  
**Baseline commit:** `8c48344bf1602da50ae6210b7bef9b4191bd57c3`  
**Applies to:** Buyer discovery, merchant workspace, products, conversations, enquiries, business records, wholesale, shop identity, notifications and merchant guidance.

## 1. The operating rule

Mudaala must feel like one connected product, not a collection of overlapping tools.

- One user need has one canonical owner and one clear place to complete it.
- Extend the existing capability before creating another destination or workflow.
- A shortcut may appear in more than one useful place, but it must open the same capability and must not create a second record or implementation.
- Contextual guidance can appear across the app; its underlying rules and source-of-truth records remain owned centrally and by the relevant business domain.
- Do not move an operation into a screen merely because it is nearby. Place it where the business responsibility belongs.
- Keep backend coordination and complexity hidden unless the merchant needs to make a decision.

**Simplicity is not putting everything on one screen. It is clear ownership, natural placement, minimal duplication and low effort.**

## 2. Capability ownership

| Capability | Canonical responsibility | Existing Mudaala owner / destination |
|---|---|---|
| Mall / Explore | Help buyers discover relevant shops, products and supply | Browse, product detail and public shop experiences |
| Products | Create and maintain customer-facing offers, product details, media, price, availability and collections | Products / My Products; publish and edit flows; Product Collections Manager |
| Profile / Shop Profile | Maintain account and business identity, contact details, location and public shop information | Profile in the account menu; shop information remains in Profile → Shop Profile |
| Design Showroom | Design the visual presentation of the shop | One entry under Profile → Shop Profile → Appearance; existing editor at `/seller/showrooms` |
| Messages | Exchange messages and maintain communication history with customers, shops and suppliers | One account-scoped Messages inbox; product enquiries and wholesale threads keep their business context |
| Enquiries | Represent a customer's business request and its context; not a second inbox | Enquiry records linked to the relevant message thread and product context |
| Sales | Record completed transactions, channels, quantities, prices, attribution and confirmation evidence | Sales records within Sales & stock; existing `/api/my/sales` workflow |
| Stock | Maintain operational stock records, stock movements and low-stock thresholds | Existing stock controls within Sales & stock; linked to business product records |
| Sell Wholesale | Publish supply offers, review retailer applications, discover suppliers and manage trading relationships | Existing Partnerships view, presented as Sell Wholesale; same business identity and login |
| Business Overview | Summarise business activity and direct the merchant to the next useful existing destination | Overview / My Business |
| Business Insights | Explain observed product and shop engagement without presenting clicks as sales | Business Insights in Overview |
| Notifications | Deliver transactional updates and relevant reminders with lifecycle controls | Shared Notifications centre and notification delivery services |
| Merchant guidance | Prioritise useful actions from reliable business facts | Existing rules-based Growth Coach and contextual surfaces; no separate merchant-facing dashboard |
| Settings | Manage account, authentication, security and preferences | Settings |
| MVP programme | Manage the existing Most Valuable Partners programme | Existing MVP programme view |

## 3. Language contract

Use these terms consistently:

- **Enquiry:** a customer's business request or expression of buying intent.
- **Message thread:** the communication history between participants, which may relate to an enquiry or wholesale application.
- **Sale:** a completed transaction recorded by the merchant or supported by the existing confirmation workflow.
- **Sales & stock:** the merchant destination for transaction records and the operational stock records used by those transactions.

A message thread may reference an enquiry. A sale may reference the enquiry that led to it. These are relationships between records, not reasons to create duplicate inboxes or sale workflows.

A contact click is not an enquiry. An enquiry is not a sale. A seller-reported sale is not a buyer-confirmed sale, and buyer confirmation is not proof that Mudaala processed payment.

**Do not put “Record a sale” in Messages.** Record and correct the transaction in Sales & stock, then link it to the relevant enquiry when appropriate.

## 4. Product and stock data boundary

The public marketplace listing and the merchant's operational stock record currently serve different purposes:

- A public `Listing` is the customer-facing offer or request that appears in discovery.
- A `BusinessProduct` is the operational item used by the existing stock and sale-recording workflow.
- The existing `BusinessProduct.listingId` relationship can connect an operational product to a public listing.

Do not create additional product forms, duplicate physical stock identities or silently migrate existing records as part of a navigation change. Any future consolidation of listing, business-product and supplier-offer identities requires a separate data audit, explicit mapping rules, tenant-isolation review and reversible migration plan.

## 5. Navigation contract

The buyer's Explore navigation remains distinct from the merchant workspace.

### Merchant desktop workspace

The desktop side panel shows the working destinations directly:

1. Overview
2. Products
3. Messages
4. Sales & stock
5. Sell Wholesale
6. MVP programme

Profile and Settings are account-level destinations in the account menu, not extra merchant-rail destinations.

The Add a product action remains a prominent, separate action at the bottom of the side panel. Notifications remain available from the header bell. Do not hide business capabilities behind a More menu or secondary dropdown.

### Merchant mobile workspace

Keep the bottom navigation focused on the four most-used actions:

1. Overview
2. Products
3. Add
4. Messages

A menu button in the header opens a left-side drawer with only business destinations not already present in the mobile bottom bar. Profile and Settings remain in the account menu. The header notification bell remains visible on merchant workspace screens, with its unread count.

The same destination names and active-state rules must be shared between desktop and mobile. Messages is the only inbox destination.

### Buyer navigation

Keep Browse / Explore, Saved, Post, My Business (when signed in) and Alerts as the buyer-facing bottom navigation. Do not expose merchant-only sections to shoppers.

## 6. Screen responsibilities and boundaries

### Overview
A concise summary and starting point. It may show urgent signals and shortcuts, but it must not become the management interface for every domain. It must not treat listing views or listing fulfilment status as transaction counts.

### Products
Own customer-facing listings and collections. Product collections belong with the listings they organise, not as a separate growth tool or dashboard.

### Messages
Own communication, read/unread state, reply status, message history and enquiry context. Shopper, merchant and trade-partner threads appear in one account-scoped inbox. Do not add transaction-entry forms here. A contextual link may take the merchant to Sales & stock without moving ownership of the sale operation.

### Sales & stock
Own sales entry, sales history, attribution, buyer confirmation status, stock items, stock movements and inventory thresholds. A sale's optional enquiry reference connects this record to the conversation journey without duplicating it.

### Shop Profile and Design Showroom
Own business identity and public presentation. The Overview shortcut is a shortcut to the existing Design Showroom editor, not another place to configure appearance.

### Sell Wholesale
Own wholesale supply offers and retailer/supplier relationships. Supplier and retailer are roles in a trade relationship, not separate Mudaala accounts or parallel identities.

### Notifications and guidance
Notifications deliver relevant events. Growth guidance identifies a next useful action. They must not compete as multiple coaching products or duplicate transactional customer-message notifications.

## 7. Contextual intelligence without feature sprawl

Use one shared, server-derived intelligence layer for facts and prioritisation. Surfaces receive only the information relevant to their responsibility:

- Overview: the most important outstanding business action.
- Messages: unread or unanswered message threads and response timing.
- Products: evidence-backed availability or listing-quality issues.
- Sales & stock: incomplete records, stock exceptions and confirmation state.
- Notifications: events that require timely attention.

The same issue must not appear as multiple competing tasks with different wording. A resolved underlying record must clear or update every related recommendation. Unknown data must remain unknown; it must not be presented as zero activity.

The Growth Coach remains a rules-based capability behind these surfaces. Do not add a separate Growth Dashboard or another AI assistant for the same purpose.

## 8. Implementation guardrails

Before adding a button, page, route, database model or notification, answer:

1. Which capability owns this operation?
2. Does the capability already exist?
3. Can the existing screen expose it with a contextual action?
4. Where is the source-of-truth record written?
5. Does the action create a second version of an existing workflow?
6. Can the user find, complete, undo or correct the action without learning another module?

A new destination is justified only when it represents a genuinely distinct responsibility that cannot be completed naturally inside an existing destination. Navigation changes must preserve existing hash routes and browser back/forward behaviour unless a separately tested migration is approved.

## 9. Delivery sequence

1. Stabilise the merchant navigation and put existing capabilities under their owners.
2. Preserve enquiry intent through authentication and establish enquiry response measurement.
3. Make sale and outcome records traceable to enquiries while keeping the transaction workflow in Sales & stock.
4. Surface existing Growth Coach priorities contextually, using one shared rules engine.
5. Validate the end-to-end journey with merchants before expanding acquisition or adding another major module.

This map is the reference for future Mudaala product, UX and engineering decisions. Update it when ownership changes; do not create competing maps for the same capabilities.
