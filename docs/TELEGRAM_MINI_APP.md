# Mudaala Merchant inside Telegram

## Product intent

Telegram is the seller's operating surface, not a miniature customer marketplace. The Mini App is a merchant workspace for operating an existing Mudaala shop. Public shop discovery and customer-facing browsing remain on the Mudaala website.

The bot is the entry point and notification/conversation channel. The Mini App is the shop environment. Both use the same Mudaala account, shop profile, listing catalogue, storage, analytics, permissions and APIs. There is no second inventory or merchant database.

## Entry and onboarding

- Production Mini App URL: https://mudaala.store/telegram
- Bot: https://t.me/MudaalaMerchantbot
- The bot's /start, /help, /shop, and linked /products responses provide an **Open My Shop** Telegram Web App keyboard button.
- /shop opens the seller workspace. /publicshop is the explicit command for the public customer-facing shop link.

A new merchant can create an account in the Mini App using the existing POST /api/auth/register flow, including Ugandan phone validation, password rules, age/Terms/Privacy confirmation and session creation. The Mini App then links the authenticated Mudaala account to the Telegram identity through POST /api/telegram/mini-app/link. It follows with a short shop-identity step (shop name, optional trade, optional district and area) and saves through the existing PUT /api/profile route. The profile service generates the permanent MU-CODE and records the normal shop-created event and welcome notification. A merchant with an existing unlinked account can sign in inside Telegram through POST /api/auth/login, link the same way and complete shop setup if they do not already have a profile.

The shop setup is deliberately small: merchants can publish their shop identity first and improve its photos, description, hours and contacts later in the existing Mudaala Account workspace. A missing location is not guessed, and district/area remain optional. Product creation and editing open the established Mudaala forms and use the same catalogue, validation and moderation paths.

The Mini App also exposes a direct **Browse Mudaala** path. Buyers can open the public Browse view without creating a Mudaala or Telegram account. Telegram is an extra way to reach the marketplace and manage a shop, not a gate around customer discovery.

## Buyer and merchant entry points

- **Browse Mudaala** opens the public marketplace at `https://mudaala.store/#/browse` and requires no account.
- **Open My Shop** opens the Mini App at `https://mudaala.store/telegram` inside Telegram using the Web App button.
- **Find products** keeps a lightweight conversational search in the bot; `/search` remains available as a shortcut.
- `/browse` is a direct public-marketplace shortcut. The bot menu and command list expose both browse and merchant workspace entry points so the shopper journey is never hidden inside seller registration.

The public Browse site remains the complete shopper experience. The Mini App is a focused merchant operating surface rather than a second version of the marketplace.

## Authentication and account linking

The Telegram Web App SDK supplies raw initData. Both Mini App endpoints validate Telegram's HMAC signature with TELEGRAM_BOT_TOKEN, enforce a ten-minute freshness window, and derive the Telegram user ID only from the signed payload.

- POST /api/telegram/mini-app/session resolves an existing hashed Telegram-to-Mudaala account mapping and creates the existing HttpOnly Mudaala session.
- POST /api/telegram/mini-app/link requires an authenticated Mudaala session, rejects a Telegram identity already mapped to a different Mudaala account, and stores the hashed mapping.
- Neither endpoint returns the bot token or a reusable session credential to browser JavaScript.
- Registration and login remain subject to the existing rate limits, phone normalization, password checks and account rules.
- The Telegram account mapping is not treated as proof of phone ownership or legal business verification.

## Merchant workspace

The Mini App provides four seller-focused areas:

- **Home:** shop identity, MU-CODE, the practical shop-to-customer journey, active listing count, recorded views, customer contact taps, shop visits, recent listings and common merchant actions.
- **Products:** the merchant's own catalogue, listing status, recorded views, price and edit/add actions. Existing Mudaala publishing and editing flows remain the write boundary.
- **Insights:** existing business analytics, including recorded listing/shop views, call and WhatsApp taps, shares, top listings and seller-recorded sales. Labels explicitly distinguish taps/views from confirmed calls, messages, unique reach or payment-verified sales.
- **My shop:** existing business profile details, edit route, the live public shop preview, a QR code tied to the same public shop URL, and native sharing with a copy-link fallback. The QR is a doorway to the existing public shop, not a second catalogue.

Product create/edit actions open existing Mudaala routes in the same Telegram webview. This preserves the established validation, prohibited-item moderation, upload quarantine, storage, listing lifecycle and ownership rules. It is intentionally not a parallel product editor or direct database-write path.

## Shop identity and sharing flow

The merchant experience should communicate Mudaala's real operating sequence:

1. Establish the shop's public identity and permanent MU-CODE.
2. Publish products into the existing Mudaala catalogue.
3. Share the shop through its public URL or a QR code that resolves to that same URL.
4. Let customers discover products and the shop on Mudaala.
5. Let customers choose to call, WhatsApp or visit the merchant.

The Mini App's QR code is generated from the authenticated merchant's existing public shop URL. It does not contain a private account identifier beyond the public shop route, and it does not create a new QR identity or tracking system. The "View customer-facing shop" action opens the actual public Mudaala shop. "Customer enquiries" opens the existing Mudaala enquiries workspace.

The home screen describes the customer journey and offers only the next practical merchant actions. It must not imply that views are customers, contact taps are completed conversations, or seller-recorded sales are payment-verified. Customers retain guest browsing; merchant authentication is only for operating the shop.

## Brand and product rules

- Use the approved Mudaala market-stall M mark and official logo lockups. Do not use the retired leaf mark or add a black circular backing.
- Keep the established forest-green, mango/marigold, warm-paper and ink palette.
- Prioritise real seller tasks and real account data.
- Preserve Mudaala's commerce model: discover nearby products and shops, then contact the seller or visit. Do not imply that Telegram checkout, escrow, delivery dispatch or payment processing is part of this surface.
- Public discovery stays open to guests. Account creation is required for selling and shop management, not for browsing.
- No fabricated products, metrics, customer activity, trust claims or testimonials.
- No generic AI dashboard styling, gradients, glassmorphism, gratuitous 3D or decorative clutter. Keep the established forest-green, mango/marigold, warm-paper and ink palette.
- Public shop links are sharing destinations only; merchant management remains private and authenticated.
- The workspace must remain usable on small Android screens and slower connections.

## BotFather configuration

After the code is merged and the production deployment is verified:

1. Open BotFather → /mybots → @MudaalaMerchantbot.
2. Configure the Mini App URL as https://mudaala.store/telegram.
3. Configure the bot menu button as **My Shop** with the same URL if it is not already set.
4. Keep Telegram Business mode disabled; it is not required for this merchant workspace. Inline mode is optional and separate from the Mini App: enable it with `/setinline` only when you want listing search from any chat (see `TELEGRAM_MERCHANT_ASSISTANT.md`, “Inline mode”).

The bot's reply-keyboard Web App button also provides an in-chat entry point and does not depend on the BotFather menu button.

## Verification gates

- Test a new Telegram identity: register, link, create shop profile and receive a MU-CODE.
- Test an existing unlinked account: sign in inside Telegram and link.
- Test an already-linked merchant: Mini App opens the correct shop and catalogue.
- Test that a Telegram identity already linked to another Mudaala account cannot be rebound.
- Test one merchant cannot access another merchant's listings, profile or analytics.
- Test product create/edit routes remain in Telegram's webview and preserve existing API validation.
- Test upload, photo quarantine/moderation and public retrieval through the existing production workflow.
- Test no initData or stale/invalid initData cannot create a session or link.
- Test small Android viewport, safe-area insets, keyboard behavior and slow network states.
- Test the merchant QR resolves to the same public shop as the customer-facing preview, and that native sharing falls back to a copyable URL.
- Test the actual Mini App from Telegram mobile after BotFather configuration. A successful CI/deploy run alone does not prove the Telegram client experience.
