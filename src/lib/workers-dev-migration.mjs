/**
 * Retire the legacy workers.dev application origin.
 *
 * Only human browser document navigations receive the migration page. API
 * calls, webhooks, assets, and every non-document request are closed with 410
 * so the old hostname cannot bypass controls applied to mudaala.store.
 */
export const WORKERS_DEV_HOST = 'mudaala-cloudflare.kaisoisaac.workers.dev'

const MIGRATION_PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta name="robots" content="noindex, nofollow, noarchive">
    <meta name="theme-color" content="#F7F5EE">
    <meta name="description" content="Mudaala has moved. Visit mudaala.store for the official marketplace.">
    <link rel="canonical" href="https://mudaala.store/">
    <title>Mudaala has moved</title>
    <style>
      :root {
        color-scheme: light;
        --paper: #F6F1E4;
        --ink: #1A1A1A;
        --green: #0B2E24;
        --green-hover: #174A39;
        --muted: #626A62;
        --line: #D8D0C1;
        --mango: #E9B824;
      }

      * { box-sizing: border-box; }

      html, body { min-height: 100%; }

      body {
        min-height: 100svh;
        margin: 0;
        display: grid;
        grid-template-rows: auto 1fr auto;
        background: var(--paper);
        color: var(--ink);
        font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: 16px;
        line-height: 1.6;
        -webkit-font-smoothing: antialiased;
        text-rendering: optimizeLegibility;
      }

      .shell {
        width: min(100% - 40px, 1080px);
        margin-inline: auto;
      }

      .masthead {
        min-height: 84px;
        display: flex;
        align-items: center;
        border-bottom: 1px solid var(--line);
      }

      .brand {
        display: inline-flex;
        align-items: center;
        width: 146px;
        min-height: 44px;
        text-decoration: none;
      }

      .brand img {
        display: block;
        width: 100%;
        height: auto;
      }

      main {
        display: grid;
        align-items: center;
        padding-block: clamp(72px, 12vh, 120px);
      }

      .message {
        width: min(100%, 620px);
        margin-inline: auto;
      }

      .eyebrow {
        display: flex;
        align-items: center;
        gap: 10px;
        margin: 0 0 18px;
        color: var(--muted);
        font-size: 0.75rem;
        font-weight: 650;
        letter-spacing: 0.09em;
        line-height: 1.4;
        text-transform: uppercase;
      }

      .eyebrow::before {
        width: 24px;
        height: 2px;
        background: var(--mango);
        content: "";
        flex: 0 0 auto;
      }

      h1 {
        margin: 0;
        color: var(--green);
        font-size: clamp(2.35rem, 6vw, 3.6rem);
        font-weight: 650;
        letter-spacing: -0.045em;
        line-height: 1.08;
        text-wrap: balance;
      }

      .description {
        max-width: 39rem;
        margin: 20px 0 0;
        color: var(--muted);
        font-size: 1.03rem;
        line-height: 1.75;
        text-wrap: pretty;
      }

      .actions { margin-top: 30px; }

      .primary-action {
        min-height: 48px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 12px;
        padding: 12px 18px;
        border: 1px solid var(--green);
        border-radius: 8px;
        background: var(--green);
        color: #FFFFFF;
        font-size: 0.94rem;
        font-weight: 650;
        text-decoration: none;
        transition: background-color 150ms ease, border-color 150ms ease, transform 150ms ease;
      }

      .primary-action:hover {
        border-color: var(--green-hover);
        background: var(--green-hover);
      }

      .primary-action:active { transform: scale(0.98); }

      .primary-action:focus-visible,
      .brand:focus-visible {
        outline: 3px solid var(--mango);
        outline-offset: 4px;
      }

      .primary-action svg { width: 17px; height: 17px; }

      .footer {
        min-height: 68px;
        display: flex;
        align-items: center;
        border-top: 1px solid var(--line);
        color: var(--muted);
        font-size: 0.84rem;
      }

      .footer p { margin: 0; }

      @media (max-width: 600px) {
        .masthead { min-height: 76px; }
        .brand { width: 132px; }
        main { padding-block: 72px 88px; }
        .eyebrow { margin-bottom: 16px; }
        h1 { font-size: clamp(2.35rem, 12vw, 3.2rem); }
        .description { margin-top: 18px; line-height: 1.7; }
        .actions { margin-top: 26px; }
        .primary-action { width: 100%; }
        .footer { min-height: 60px; }
      }

      @media (prefers-reduced-motion: reduce) {
        .primary-action { transition: none; }
        .primary-action:active { transform: none; }
      }
    </style>
  </head>
  <body>
    <header class="masthead shell">
      <a class="brand" href="https://mudaala.store/" aria-label="Mudaala home">
        <img src="https://mudaala.store/logo.svg" alt="Mudaala" width="142" height="44">
      </a>
    </header>

    <main class="shell">
      <section class="message" aria-labelledby="page-title">
        <p class="eyebrow">We have a new address</p>
        <h1 id="page-title">Mudaala has moved.</h1>
        <p class="description">Our marketplace now lives at a new address. Continue there to discover shops, browse products and connect directly with sellers.</p>
        <div class="actions">
          <a class="primary-action" href="https://mudaala.store/" aria-label="Continue to mudaala.store">
            <span>Visit mudaala.store</span>
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
              <path d="M3.5 10h12M10 4.5l5.5 5.5-5.5 5.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </a>
        </div>
      </section>
    </main>

    <footer class="footer shell">
      <p>Buy and sell near you.</p>
    </footer>
  </body>
</html>`

const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  // This host-specific notice must never be shared or cached across domains.
  'cache-control': 'private, no-store, max-age=0, must-revalidate',
  'cdn-cache-control': 'no-store',
  'vary': 'Host',
  'content-security-policy': "default-src 'none'; img-src https://mudaala.store; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow, noarchive',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
}

/**
 * Return a migration response only for an actual browser document request to
 * the legacy hostname. Returning null leaves APIs and all other Worker traffic
 * untouched.
 */
const RETIRED_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'private, no-store, max-age=0, must-revalidate',
  'cdn-cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow, noarchive',
}

/**
 * The legacy hostname is a migration-only surface. Browser document
 * navigations receive the move notice; every other request gets 410 Gone.
 * APIs, webhooks, assets and machine requests must use the canonical hostname.
 */
export function getWorkersDevMigrationResponse(request) {
  const url = new URL(request.url)
  if (url.hostname !== WORKERS_DEV_HOST) return null

  const accept = request.headers.get('accept') ?? ''
  const fetchDestination = request.headers.get('sec-fetch-dest')
  const isDocumentNavigation =
    (request.method === 'GET' || request.method === 'HEAD') &&
    url.pathname !== '/api' &&
    !url.pathname.startsWith('/api/') &&
    (accept.includes('text/html') || accept.includes('application/xhtml+xml')) &&
    (!fetchDestination || fetchDestination === 'document')

  if (isDocumentNavigation) {
    return new Response(request.method === 'HEAD' ? null : MIGRATION_PAGE, {
      status: 200,
      headers: PAGE_HEADERS,
    })
  }

  return new Response(
    request.method === 'HEAD'
      ? null
      : JSON.stringify({ error: 'This address has been retired. Use https://mudaala.store.' }),
    { status: 410, headers: RETIRED_HEADERS },
  )
}
