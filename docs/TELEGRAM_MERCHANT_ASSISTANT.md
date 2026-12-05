# Telegram Merchant Assistant — first integration slice

## Scope

This opt-in channel reuses Mudaala's existing user, shop and listing records. It does not create a second inventory database or replace in-app chat, phone or WhatsApp contact.

Current bot commands include `/start`, `/help`, `/link CODE`, `/unlink`, `/shop`, `/products`, `/post`, `/collections`, `/enquiries`, `/publicshop`, `/search`, `/browse` and `/feedback`. The `/post` flow supports new product creation from a Telegram photo: it collects product details, then uses Mudaala's existing listing validation, prohibited-item checks, upload quarantine and image moderation pipeline before publishing. It does not create a separate catalogue or bypass the normal listing publisher. Richer catalogue editing and shop-profile management remain in the secure Mudaala workspace.

## Product-quality guardrails

- Keep the bot and Mini App within Mudaala's existing product identity and design system. Do not introduce generic chatbot templates, AI-generated UI copy, decorative gradients, stock/placeholder imagery, emoji-heavy controls, or unrelated icon libraries.
- Do not fabricate shops, listings, prices, availability, seller ratings, customer activity or analytics. Product discovery must query active, non-seed Mudaala listings; seller-reported availability must remain clearly labelled as unverified.
- Use deterministic backend commands for search, linking, enquiries, replies, consent, and account changes. The language model may explain and guide, but it cannot write to the database, trigger an action, or claim an action succeeded.
- Keep model replies short, factual and explicit about uncertainty. If the model/provider is unavailable, use a plain, accurate fallback and preserve all deterministic bot commands.
- Do not add features merely to make the bot appear intelligent. Every surface must solve a real merchant or shopper task and be testable against actual backend behaviour.

## Secrets

Configure `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` and `GROQ_API_KEY` as Cloudflare Worker Secrets, never vars or committed files. Also configure `TELEGRAM_BOT_TOKEN` and `CLOUDFLARE_API_TOKEN` as GitHub Actions repository secrets. The registration workflow first verifies the token with Telegram `getMe` and confirms that it belongs to `@MudaalaMerchantbot`; only then does it synchronize that exact token and a stable HMAC-derived webhook secret to the production Worker before registering the webhook. This keeps the token used by Telegram registration and the Worker runtime aligned. The webhook secret must be 1–256 characters and use only letters, numbers, underscores or hyphens. `GROQ_API_KEY` is the key from the Groq Console; it is used only by the server-side Telegram assistant and must never be exposed to the browser or committed to Git.

## Conversational assistant\n\nOrdinary private-chat messages are routed to the Mudaala conversational assistant using Groq (`openai/gpt-oss-120b`). The assistant keeps a short, per-Telegram-user conversation history in `AppSetting`, keyed by a SHA-256 digest, with a 24-hour expiry and a bounded message count. Linked shop context is read-only and limited to public shop identity fields. The model cannot execute database writes, access credentials, or change shop data. Account creation, richer catalogue editing, shop-profile changes and detailed insights remain in the secure Mini App. New product/photo publishing is available through the validated `/post` workflow. If Groq is unavailable or the key is missing, the bot returns a safe fallback rather than the old “unknown command” response.\n\n## Registration

The *Register Telegram Merchant Assistant webhook* GitHub Actions workflow is the production registration path. It checks the Bot API token with `getMe`, verifies the username is exactly `@MudaalaMerchantbot`, synchronizes the token and webhook secret to the Cloudflare Worker, then registers `https://mudaala.store/api/telegram/webhook` with message, callback-query and inline-query updates. It does not drop pending updates.

If Telegram returns `Unauthorized`, the GitHub Actions `TELEGRAM_BOT_TOKEN` secret is stale, malformed or belongs to another bot. Obtain the current API token from BotFather for `@MudaalaMerchantbot`, replace the GitHub Actions repository secret, then dispatch the registration workflow again. The token is never printed by the workflow and must never be committed to source control or pasted into chat.

## Inline-keyboard-first merchant interaction

The private bot chat is navigated primarily through Telegram inline keyboards attached to bot messages. The main merchant menu exposes product posting, active products, customer enquiries, collections, the public shop link, product discovery, feedback and the full My Shop workspace. Each list or detail view provides a route back to its parent view or the main menu.

Merchant enquiry handling is button-driven: open Customer enquiries, tap the relevant enquiry, tap Reply to customer, then type the message body. The server verifies that the enquiry belongs to the currently linked Mudaala account before accepting and delivering the reply. Slash commands remain available as compatibility shortcuts and emergency fallbacks; merchants should not need to remember them for normal navigation.

Product posting still requires the merchant to send a product photo and enter the product details because Telegram buttons cannot supply those inputs. Inline Cancel and Main menu actions remain available during the guided flow. Existing listing validation, prohibited-item checks, photo quarantine and moderation, and the shared listing publisher remain authoritative.

## Public Browse and Mini App entry

The private-chat menu keeps public shopping separate from shop operations:

- **Browse Mudaala** opens `https://mudaala.store/#/browse`; shoppers do not need to create an account.
- **Open My Shop** launches the merchant Mini App at `https://mudaala.store/telegram` as a Telegram Web App.
- **Find products** starts a short in-chat product search, while `/browse` opens the public Mudaala marketplace directly.

The Mini App uses the existing Mudaala account, shop profile, MU-CODE, listing catalogue, photo storage and analytics. A new seller registers or signs in, completes a small shop-identity form through the existing profile API and then adds products using the established Mudaala publish flow. It is not a second marketplace or stock database.

## Inline mode (search from any chat)

Typing `@MudaalaMerchantbot sneakers` in any Telegram chat searches Mudaala listings and lets the person pick one to send into that chat. It uses the same query as `/search` (active, non-seed, unexpired offers), so inline results and bot results always match.

- Read-only and stateless: no linked account is needed, and nothing about the person or the query is stored. Inline updates skip the per-update dedupe row that messages use, and a failed inline query is logged but not retried.
- Public data only: title, price, area, shop name, seller-reported availability and the public listing link. Seller phone numbers and Telegram identifiers are never included.
- An empty query (just `@MudaalaMerchantbot`) shows the newest listings; a query with no searchable word (for example one letter) returns nothing.
- Listings with a secure public photo are returned as visual Telegram photo cards, with product title, price, availability and location in the caption and a direct View listing link. Listings without a usable public photo retain a text-result fallback.
- Telegram accepts JPEG only for inline photo results. New web uploads are encoded as JPEG in the browser; older public PNG/WebP uploads are converted on demand by `GET /api/telegram/photo/<token>.jpg`. The endpoint accepts only original `photos/` objects, not quarantine files or generated thumbnails, and uses the Cloudflare Images binding `IMAGES` in `wrangler.jsonc`. Converted images are cached as immutable derivatives. Images binding transformations are billed by unique source/parameter combination; repeat transformations for the same combination within a calendar month are not billed again.

## Photos in the bot chat

`/search` sends up to three product photo cards followed by the remaining text results. `/products`, collection product views, and shopper enquiry confirmation also show best-effort photo cards. A photo conversion or send failure never blocks the ordinary text response.
- Up to 10 results per query, rate-limited to 40 queries per Telegram user per minute. Results are marked non-personal and cached by Telegram for 30–60 seconds, so brand-new listings can take up to a minute to appear.
- Enabling it takes two steps after deploy: in BotFather, send `/setinline`, select `@MudaalaMerchantbot` and set a placeholder such as “Search Mudaala listings…”; then dispatch the *Register Telegram Merchant Assistant webhook* workflow so Telegram subscribes to `inline_query` updates. The workflow verifies the bot identity and synchronizes the same token and webhook secret used by the production Worker.

## Merchant flow

1. Sign in to Mudaala and open Account.
2. Generate a one-time code valid for 10 minutes.
3. Open [@MudaalaMerchantbot](https://t.me/MudaalaMerchantbot) and send `/link CODE`.
4. Use `/shop` or `/products` to review your shop, or send `/post` and attach a product photo to start a validated new-product publishing flow.

The code is random, stored only as a SHA-256 digest, single-use and short-lived. Telegram user IDs are hashed before database keys are created. Only private chats are accepted. The webhook verifies Telegram's secret header, enforces a 64 KiB streaming request-body limit, deduplicates update IDs, rate-limits chat traffic and periodically removes old Telegram-only link-code and update-marker records.

## Buyer account identity

A signed-in shopper's Telegram enquiry is attached to their Mudaala account only after the same Telegram identity has been linked with that account using the one-time `/link CODE` flow. The webhook verifies the account mapping both when the deep link is opened and again when the buyer confirms. A forwarded link cannot attach an enquiry to another person's account. Guest enquiries remain Telegram-identified and are available through `/messages` and `/respond`; they are not silently assigned to a browser account.

Telegram account linking is separate from seller enquiry opt-in. A linked shopper does not automatically become a merchant or receive merchant-only commands. Only an account with a shop profile can enable Telegram enquiries on its listings. Each Mudaala account has one active Telegram identity: linking a replacement identity revokes the previous mapping. Existing legacy mappings are lazily adopted only when exactly one Telegram identity exists for that account; ambiguous multi-links are denied until the owner links again. Send `/unlink` from the connected private Telegram chat to disconnect it. Disconnect removes the identity mapping and disables merchant Telegram enquiries by clearing the merchant chat destination and activation. A fresh one-time code is required to reconnect.

## Follow-up work\n\nThe first conversational slice answers natural-language questions and guides users to the correct secure workspace. The next slice can add explicitly allowlisted, server-validated shop-registration actions (using the existing `businessProfileSchema` and profile rules); do not allow the model to write to Prisma or bypass validation.

The Account UI includes the one-time code generation and copy flow. Telegram disconnection is currently available through the bot's private-chat `/unlink` command; a dedicated Account UI disconnect control remains future work. Product creation/editing/photo upload are later slices. Do not enable listing creation in Telegram by writing directly to Prisma; route it through the existing validated listing and photo-moderation services.
