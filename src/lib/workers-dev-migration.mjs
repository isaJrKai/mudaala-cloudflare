/**
 * Public landing page for the retired workers.dev hostname.
 *
 * Keep the decision at the outer Worker boundary so legacy-host traffic never
 * enters Next.js/OpenNext, while the canonical custom domain is untouched.
 */
export const WORKERS_DEV_HOST = 'mudaala-cloudflare.kaisoisaac.workers.dev'

const MIGRATION_PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta name="robots" content="noindex, nofollow, noarchive">
    <meta name="theme-color" content="#F6F3EB">
    <meta name="description" content="Mudaala has moved. Visit mudaala.store for the official marketplace.">
    <link rel="canonical" href="https://mudaala.store/">
    <title>Mudaala has moved</title>
    <style>
      :root {
        color-scheme: light;
        --paper: #F6F3EB;
        --ink: #202922;
        --green: #0F3D2E;
        --green-hover: #174D3B;
        --muted: #626A62;
        --line: #DCD6C9;
        --mango: #E9B824;
      }

      * { box-sizing: border-box; }
      html, body { min-height: 100%; }

      body {
        margin: 0;
        min-height: 100svh;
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

      a { color: inherit; }

      .shell {
        width: min(100% - 48px, 1120px);
        margin-inline: auto;
      }

      .masthead {
        min-height: 104px;
        display: flex;
        align-items: center;
        border-bottom: 1px solid var(--line);
      }

      .brand {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        color: var(--green);
        text-decoration: none;
      }

      .brand-mark {
        width: 34px;
        height: 44px;
        flex: 0 0 auto;
      }

      .brand-name {
        font-family: Georgia, "Times New Roman", serif;
        font-size: 1.65rem;
        font-weight: 600;
        letter-spacing: -0.055em;
        line-height: 1;
      }

      main {
        display: grid;
        align-items: center;
        padding-block: clamp(76px, 12vh, 132px);
      }

      .message {
        width: min(100%, 680px);
        margin-inline: auto;
      }

      .eyebrow {
        display: flex;
        align-items: center;
        gap: 11px;
        margin: 0 0 24px;
        color: var(--muted);
        font-size: 0.72rem;
        font-weight: 700;
        letter-spacing: 0.15em;
        line-height: 1.4;
        text-transform: uppercase;
      }

      .eyebrow::before {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--mango);
        content: "";
        flex: 0 0 auto;
      }

      h1 {
        max-width: 10ch;
        margin: 0;
        color: var(--green);
        font-family: Georgia, "Times New Roman", serif;
        font-size: clamp(3.2rem, 8vw, 5.9rem);
        font-weight: 500;
        letter-spacing: -0.065em;
        line-height: 0.99;
        text-wrap: balance;
      }

      .description {
        max-width: 43rem;
        margin: 28px 0 0;
        color: var(--muted);
        font-size: clamp(1rem, 1.5vw, 1.14rem);
        line-height: 1.8;
        text-wrap: pretty;
      }

      .actions { margin-top: 34px; }

      .primary-action {
        min-height: 52px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 15px;
        padding: 13px 19px;
        border: 1px solid var(--green);
        border-radius: 7px;
        background: var(--green);
        color: #FFFDF6;
        font-size: 0.96rem;
        font-weight: 650;
        text-decoration: none;
        transition: background-color 150ms ease, border-color 150ms ease, transform 150ms ease;
      }

      .primary-action:hover {
        border-color: var(--green-hover);
        background: var(--green-hover);
      }

      .primary-action:active { transform: translateY(1px); }

      .primary-action:focus-visible,
      .brand:focus-visible,
      .official-address a:focus-visible {
        outline: 3px solid var(--mango);
        outline-offset: 4px;
      }

      .primary-action svg { width: 17px; height: 17px; }

      .official-address {
        margin: 16px 0 0;
        color: var(--muted);
        font-size: 0.9rem;
      }

      .official-address a {
        margin-left: 5px;
        color: var(--green);
        font-weight: 650;
        text-underline-offset: 4px;
      }

      .footer {
        min-height: 76px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 18px;
        border-top: 1px solid var(--line);
        color: var(--muted);
        font-size: 0.84rem;
      }

      .footer p { margin: 0; }

      @media (max-width: 600px) {
        .shell { width: min(100% - 40px, 1120px); }
        .masthead { min-height: 84px; }
        .brand-mark { width: 29px; height: 38px; }
        .brand-name { font-size: 1.48rem; }
        main { padding-block: 76px 88px; }
        .eyebrow { margin-bottom: 20px; font-size: 0.67rem; }
        h1 { max-width: 9ch; font-size: clamp(3.1rem, 15vw, 4.6rem); }
        .description { margin-top: 22px; line-height: 1.7; }
        .actions { margin-top: 28px; }
        .primary-action { width: 100%; }
        .footer { min-height: 70px; align-items: flex-start; flex-direction: column; justify-content: center; gap: 2px; }
      }

      @media (prefers-reduced-motion: reduce) {
        .primary-action { transition: none; }
        .primary-action:active { transform: none; }
      }
    </style>
  </head>
  <body>
    <header class="masthead shell">
      <a class="brand" href="https://mudaala.store/" aria-label="Mudaala official website">
        <svg class="brand-mark" viewBox="250 56 180 236" role="img" aria-label="Mudaala market-stall mark" xmlns="http://www.w3.org/2000/svg">
          <path d="M250 56 H430 V82 a30 30 0 0 1 -60 0 a30 30 0 0 1 -60 0 a30 30 0 0 1 -60 0 Z" fill="#E9B824"/>
          <path d="M416 232 L392 152 L340 202 L288 152 L264 232 C264 292 416 292 416 232 Z" fill="none" stroke="#0B2E24" stroke-width="28" stroke-linejoin="round" stroke-linecap="round"/>
        </svg>
        <span class="brand-name">Mudaala</span>
      </a>
    </header>

    <main class="shell">
      <section class="message" aria-labelledby="page-title">
        <p class="eyebrow">Our address has changed</p>
        <h1 id="page-title">Mudaala has moved.</h1>
        <p class="description">The marketplace now lives at mudaala.store. Continue there to discover shops, browse products and connect with sellers.</p>

        <div class="actions">
          <a class="primary-action" href="https://mudaala.store/" aria-label="Go to the official Mudaala marketplace">
            <span>Go to Mudaala</span>
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
              <path d="M3.5 10h12M10 4.5l5.5 5.5-5.5 5.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </a>
          <p class="official-address">Official address <a href="https://mudaala.store/">mudaala.store</a></p>
        </div>
      </section>
    </main>

    <footer class="footer shell">
      <p>Buy and sell near you.</p>
      <p>Mudaala · Official marketplace</p>
    </footer>
  </body>
</html>`

const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'public, max-age=300, s-maxage=300, stale-while-revalidate=60',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow, noarchive',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
}

export function getWorkersDevMigrationResponse(request) {
  const url = new URL(request.url)
  if (url.hostname !== WORKERS_DEV_HOST) return null

  if (request.method === 'GET' || request.method === 'HEAD') {
    return new Response(request.method === 'HEAD' ? null : MIGRATION_PAGE, {
      status: 200,
      headers: PAGE_HEADERS,
    })
  }

  return new Response('This address no longer accepts application requests. Visit https://mudaala.store/.', {
    status: 410,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-robots-tag': 'noindex, nofollow, noarchive',
    },
  })
}
