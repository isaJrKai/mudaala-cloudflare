/**
 * Chromium regression check for mobile horizontal overflow across the main app views.
 * Intentional horizontal carousels (such as category chips) are excluded from
 * per-element bounds checks; the page shell and ordinary content must fit.
 */
const base = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
const widths = [320, 360, 375, 390, 414, 430, 640, 768, 1024, 1280, 1536];
const routes = ['home', 'browse', 'basket', 'publish', 'my-listings', 'saved', 'notifications', 'account', 'settings', 'following', 'business'];
const height = 844;
const tolerance = 1;
const spotlightScreenshotDir = process.env.SPOTLIGHT_SCREENSHOT_DIR;
const spotlightTestPhotos = {
  tall: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=720&h=960&q=80',
  wide: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=960&h=640&q=80',
};

async function inspectRoute(browser, width, route) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
  const page = await context.newPage();

  try {
    if (route === 'browse' && width === 390) {
      // Seed only this isolated guest browser context so the reset path is
      // exercised without touching a real account or production preference.
      await page.addInitScript(() => {
        localStorage.setItem('mudaala:category-interests:guest', JSON.stringify([{
          category: 'electronics',
          score: 12,
          lastSelectedAt: new Date().toISOString(),
        }]));
      });
    }
    if (route === 'browse' && spotlightScreenshotDir && [360, 390, 768, 1280].includes(width)) {
      // The CI seed deliberately contains no photos. Capture its real Browse
      // listings, then inject controlled portrait/landscape fixtures into only
      // this isolated browser response for deterministic visual verification.
      let spotlightFixtureListings = [];
      await page.route('**/api/listings?**', async listingsRoute => {
        const response = await listingsRoute.fetch();
        if (!response.ok) {
          await listingsRoute.fulfill({ response });
          return;
        }
        const payload = await response.json();
        spotlightFixtureListings = Array.isArray(payload.items) ? payload.items : [];
        const headers = { ...response.headers() };
        delete headers['content-length'];
        delete headers['content-encoding'];
        await listingsRoute.fulfill({ response, headers, body: JSON.stringify(payload) });
      });
      await page.route('**/api/recommendations?**', async requestRoute => {
        const response = await requestRoute.fetch();
        if (!response.ok) {
          await requestRoute.fulfill({ response });
          return;
        }
        const payload = await response.json();
        const sourceItems = Array.isArray(payload.items) && payload.items.length
          ? payload.items
          : spotlightFixtureListings;
        if (sourceItems.length) {
          const [topPick, ...recommendations] = sourceItems;
          payload.hero = { ...topPick, photos: [spotlightTestPhotos.tall] };
          payload.items = recommendations.map((listing, index) => ({
            ...listing,
            photos: [index % 2 === 0 ? spotlightTestPhotos.wide : spotlightTestPhotos.tall],
          }));
        }
        const headers = { ...response.headers() };
        delete headers['content-length'];
        delete headers['content-encoding'];
        await requestRoute.fulfill({ response, headers, body: JSON.stringify(payload) });
      });
    }
    await page.goto(base + '/#/' + route, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.locator('main').waitFor({ state: 'visible', timeout: 15000 });
    let browseLayout = 'not-applicable';
    if (route === 'browse') {
      // Browse may use one primary results grid, several category-feed grids,
      // or a deliberate empty state. Do not require one legacy test id.
      // A rendered API error remains a hard failure rather than being counted
      // as an empty catalogue.
      await page.waitForFunction(() => {
        const readySelectors = [
          '[data-testid="listing-results-grid"]',
          '[data-testid="listing-feed-grid"]',
          '[data-testid="browse-empty-state"]',
          '[data-testid="browse-error-state"]',
        ];
        return readySelectors.some((selector) =>
          [...document.querySelectorAll(selector)].some((element) => {
            const rect = element.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
          }),
        );
      }, null, { timeout: 30000 });

      browseLayout = await page.evaluate(() => {
        const error = document.querySelector('[data-testid="browse-error-state"]');
        if (error) return { kind: 'error', message: (error.innerText || '').trim().slice(0, 240) };
        const grids = [...document.querySelectorAll(
          '[data-testid="listing-results-grid"], [data-testid="listing-feed-grid"]',
        )].filter((element) => {
          const rect = element.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        });
        const empty = document.querySelector('[data-testid="browse-empty-state"]');
        return {
          kind: grids.length ? 'grids' : empty ? 'empty' : 'unresolved',
          columns: grids.map((element) =>
            getComputedStyle(element).gridTemplateColumns.split(' ').length,
          ),
        };
      });

      if (browseLayout.kind === 'error') {
        throw new Error('Browse failed to load its results: ' + browseLayout.message);
      }
      if (browseLayout.kind === 'unresolved') {
        throw new Error('Browse did not render a results grid or an explicit empty state');
      }
      if (browseLayout.kind === 'grids') {
        // Browse uses two compact columns on phones, three on tablet,
        // and four on desktop to match the Gumtree-inspired discovery grid.
        const expectedColumns = width < 640 ? 2 : width >= 1024 ? 4 : 3;
        const incorrect = browseLayout.columns.filter((columns) => columns !== expectedColumns);
        if (incorrect.length) {
          throw new Error(JSON.stringify({
            route, viewport: width, expectedColumns, actualColumns: browseLayout.columns,
          }));
        }

        // Shared discovery cards keep a consistent 4:3 photo crop across
        // Browse, home shelves, recent offers and saved-product surfaces.
        const cardLayout = await page.evaluate(() => {
          const roots = [...document.querySelectorAll(
            '[data-testid="listing-results-grid"], [data-testid="listing-feed-grid"]',
          )].flatMap((grid) => [...grid.querySelectorAll('.group.flex.h-full.flex-col')]);
          const ratios = roots.map((card) => {
            const photo = card.querySelector('div[class*="aspect-[4/3]"]');
            if (!photo) return null;
            const rect = photo.getBoundingClientRect();
            return rect.height > 0 ? rect.width / rect.height : null;
          }).filter((ratio) => ratio !== null);
          const heartTargets = roots.flatMap((card) =>
            [...card.querySelectorAll('button[aria-label^="Love "], button[aria-label^="Remove "]')]
              .map((button) => {
                const rect = button.getBoundingClientRect();
                return { width: rect.width, height: rect.height };
              }),
          );
          return { cardCount: roots.length, ratios, heartTargets };
        });
        const incorrectRatios = cardLayout.ratios.filter((ratio) => Math.abs(ratio - 4 / 3) > 0.04);
        const undersizedHearts = cardLayout.heartTargets.filter((target) =>
          target.width < 44 || target.height < 44,
        );
        if (cardLayout.cardCount > 0 && (incorrectRatios.length || undersizedHearts.length)) {
          throw new Error(JSON.stringify({
            route, viewport: width, cardLayout, incorrectRatios, undersizedHearts,
          }));
        }
      }
      // Spotlight photos sit in square frames so no product is cropped to a banner.
      const spotlight = page.locator('[data-testid="home-product-hero"]');
      const captureSpotlight = Boolean(spotlightScreenshotDir && [360, 390, 768, 1280].includes(width));
      if (captureSpotlight) {
        await spotlight.waitFor({ state: 'visible', timeout: 20000 });
        await page.waitForFunction(() => {
          const root = document.querySelector('[data-testid="home-product-hero"]');
          if (!root) return false;
          const images = [...root.querySelectorAll('img:not([aria-hidden="true"])')];
          return images.length > 0 && images.every(image => image.complete && image.naturalWidth > 0);
        }, null, { timeout: 30000 });
      }
      if (await spotlight.count()) {
        const ratios = await spotlight.locator('[data-testid="home-product-hero-media"]').evaluateAll(nodes => nodes.map(node => {
          const rect = node.getBoundingClientRect();
          return rect.width / Math.max(1, rect.height);
        }));
        if (!ratios.length || ratios.some(ratio => Math.abs(ratio - 1) > 0.02)) {
          throw new Error('Spotlight photos should sit in square frames: ' + JSON.stringify({ viewport: width, ratios }));
        }
        console.log(JSON.stringify({ viewport: width, spotlight: 'pass', ratios }));
        if (spotlightScreenshotDir && [360, 390, 768, 1280].includes(width)) {
          const fs = await import('node:fs/promises');
          const path = await import('node:path');
          await fs.mkdir(spotlightScreenshotDir, { recursive: true });
          const photoShapes = await spotlight.locator('img:not([aria-hidden="true"])').evaluateAll(images => images.map(image => ({
            width: image.naturalWidth,
            height: image.naturalHeight,
            ratio: image.naturalWidth / Math.max(1, image.naturalHeight),
          })).filter(photo => photo.width > 0 && photo.height > 0));
          if (!photoShapes.some(photo => photo.ratio < 0.9) || !photoShapes.some(photo => photo.ratio > 1.1)) {
            throw new Error('Spotlight screenshot fixture must contain both a tall and a wide loaded photo: ' + JSON.stringify({ viewport: width, photoShapes }));
          }
          await page.screenshot({
            path: path.join(spotlightScreenshotDir, `browse-spotlight-${width}.png`),
            fullPage: false,
            animations: 'disabled',
          });
          console.log(JSON.stringify({ viewport: width, spotlightScreenshot: 'saved', photoShapes }));
        }
      } else {
        console.log(JSON.stringify({ viewport: width, spotlight: 'skipped-no-eligible-hero' }));
      }

      const dailyDropGrid = page.locator('[data-testid="daily-drop-grid"]');
      if (await dailyDropGrid.count()) {
        const dropColumns = await dailyDropGrid.first().evaluate((element) =>
          getComputedStyle(element).gridTemplateColumns.split(' ').length,
        );
        const expectedDropColumns = width < 640 ? 2 : width >= 1024 ? 4 : 3;
        if (dropColumns !== expectedDropColumns) {
          throw new Error(JSON.stringify({
            route, viewport: width, expectedDailyDropColumns: expectedDropColumns, actualDailyDropColumns: dropColumns,
          }));
        }
      }

      if (width === 390) {
        const reset = page.getByTestId('reset-category-preferences');
        await reset.waitFor({ state: 'visible', timeout: 10000 });
        await reset.click();
        await page.waitForFunction(() => {
          const button = document.querySelector('[data-testid="reset-category-preferences"]');
          const raw = localStorage.getItem('mudaala:category-interests:guest');
          let empty = raw === null;
          try {
            const parsed = JSON.parse(raw || '[]');
            empty = empty || (Array.isArray(parsed) && parsed.length === 0);
          } catch { /* keep a corrupt value visible as a test failure */ }
          return !button && empty;
        }, null, { timeout: 10000 });
      }

      // Search intent must wait for the final stable input, independently of
      // the faster 350ms filter debounce. Observe requests without relying on
      // timing-sensitive server aggregates.
      const analyticsQueries = [];
      page.on('request', request => {
        if (request.method() !== 'POST') return;
        try {
          if (new URL(request.url()).pathname !== '/api/marketplace-search-analytics') return;
          analyticsQueries.push(JSON.parse(request.postData() || '{}').query);
        } catch { /* malformed requests are still caught by the missing assertion */ }
      });
      const search = page.locator('input[type="search"]');
      await search.fill('ph');
      await page.waitForTimeout(450);
      await search.fill('phone');
      await page.waitForTimeout(450);
      await search.fill('phone charger');
      await page.waitForTimeout(700);
      if (analyticsQueries.length !== 0) {
        throw new Error('Partial search prefixes were measured before the final query settled: ' + JSON.stringify(analyticsQueries));
      }
      await page.waitForTimeout(700);
      if (JSON.stringify(analyticsQueries) !== JSON.stringify(['phone charger'])) {
        throw new Error('Expected exactly one settled full-query event: ' + JSON.stringify(analyticsQueries));
      }
      await page.waitForTimeout(300);
      if (analyticsQueries.length !== 1) {
        throw new Error('A Browse rerender duplicated the settled search event: ' + JSON.stringify(analyticsQueries));
      }

      // Two-character product/brand terms remain eligible for measurement.
      await search.fill('HP');
      await page.waitForTimeout(1300);
      if (JSON.stringify(analyticsQueries) !== JSON.stringify(['phone charger', 'HP'])) {
        throw new Error('A legitimate two-character term was dropped or duplicated: ' + JSON.stringify(analyticsQueries));
      }
      await search.fill('TV');
      await page.waitForTimeout(1300);
      if (JSON.stringify(analyticsQueries) !== JSON.stringify(['phone charger', 'HP', 'TV'])) {
        throw new Error('A legitimate two-character term was dropped or duplicated: ' + JSON.stringify(analyticsQueries));
      }

      // Clearing before the settle interval must cancel the pending event.
      await search.fill('copper scrap');
      await page.waitForTimeout(500);
      await search.fill('');
      await page.waitForTimeout(1400);
      if (JSON.stringify(analyticsQueries) !== JSON.stringify(['phone charger', 'HP', 'TV'])) {
        throw new Error('Clearing Browse search failed to cancel pending intent: ' + JSON.stringify(analyticsQueries));
      }
    }
    await page.waitForTimeout(250);

    const result = await page.evaluate(() => {
      const viewportWidth = document.documentElement.clientWidth;
      const visible = element => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return rect.width > 0 && rect.height > 0 &&
          style.display !== 'none' && style.visibility !== 'hidden' &&
          style.position !== 'fixed' && style.position !== 'absolute';
      };
      const hasHorizontalScrollAncestor = element => {
        let ancestor = element.parentElement;
        while (ancestor && ancestor !== document.body && ancestor !== document.documentElement) {
          const style = getComputedStyle(ancestor);
          if (/(auto|scroll)/.test(style.overflowX) && ancestor.scrollWidth > ancestor.clientWidth + 1) return true;
          ancestor = ancestor.parentElement;
        }
        return false;
      };
      // Scan the whole rendered document, not only main: the mobile bottom nav,
      // cart dock, install prompt and floating feedback control live outside it.
      const selectors = ['body *'];
      const checked = new Set();
      const elements = [];
      for (const selector of selectors) {
        for (const element of document.querySelectorAll(selector)) {
          if (checked.has(element)) continue;
          // SVG child geometry (paths, strokes and glyphs) can have a geometric
          // bounding box outside the SVG viewport without creating document
          // overflow. The SVG viewport itself remains in the scan, so a truly
          // oversized or off-screen icon/container is still reported.
          if (element.namespaceURI === 'http://www.w3.org/2000/svg' &&
              element.tagName.toLowerCase() !== 'svg') continue;
          if (!visible(element)) continue;
          checked.add(element);
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          const horizontalScroller = /(auto|scroll)/.test(style.overflowX) &&
            element.scrollWidth > element.clientWidth + 1;
          // Natural inline content can make arbitrary wrappers report a larger
          // scrollWidth without causing clipping or page-level horizontal scroll.
          // Keep the intrinsic-width assertion focused on interactive controls,
          // where a clipped or spilling label/icon is a real usability defect.
          const interactiveControl = element.matches('button, a, input, select, textarea, [role="button"]');
          const controlContentOverflow = interactiveControl && !horizontalScroller &&
            element.scrollWidth > element.clientWidth + 1;
          elements.push({
            selector,
            tag: element.tagName.toLowerCase(),
            className: typeof element.className === 'string' ? element.className.slice(0, 120) : '',
            text: (element.innerText || element.getAttribute('aria-label') || '').trim().slice(0, 90),
            left: Math.round(rect.left * 100) / 100,
            right: Math.round(rect.right * 100) / 100,
            width: Math.round(rect.width * 100) / 100,
            clientWidth: element.clientWidth,
            scrollWidth: element.scrollWidth,
            overflowX: style.overflowX,
            controlContentOverflow,
            horizontalScroller,
            position: style.position,
            inHorizontalScroller: hasHorizontalScrollAncestor(element),
          });
        }
      }
      const main = document.querySelector('main');
      return {
        viewportWidth,
        documentClientWidth: document.documentElement.clientWidth,
        documentScrollWidth: document.documentElement.scrollWidth,
        bodyClientWidth: document.body.clientWidth,
        bodyScrollWidth: document.body.scrollWidth,
        mainClientWidth: main?.clientWidth ?? null,
        mainScrollWidth: main?.scrollWidth ?? null,
        hash: window.location.hash,
        headings: Array.from(document.querySelectorAll('main h1, main h2')).map(el => (el.innerText || '').trim()).filter(Boolean).slice(0, 10),
        elements,
      };
    });

    const offenders = result.elements.filter(element =>
      !element.inHorizontalScroller &&
      (element.right > result.viewportWidth + tolerance ||
        element.left < -tolerance ||
        element.controlContentOverflow)
    ).sort((a, b) => {
      const aOutside = a.right > result.viewportWidth + tolerance || a.left < -tolerance;
      const bOutside = b.right > result.viewportWidth + tolerance || b.left < -tolerance;
      return Number(bOutside) - Number(aOutside) ||
        (b.scrollWidth - b.clientWidth) - (a.scrollWidth - a.clientWidth);
    });
    const shellOverflow = result.mainScrollWidth !== null &&
      result.mainScrollWidth > result.mainClientWidth + tolerance;
    if (offenders.length || shellOverflow) {
      throw new Error(JSON.stringify({
        viewport: width,
        shellOverflow,
        offenders: offenders.slice(0, 50),
        document: {
          clientWidth: result.documentClientWidth,
          scrollWidth: result.documentScrollWidth,
          bodyClientWidth: result.bodyClientWidth,
          bodyScrollWidth: result.bodyScrollWidth,
          mainClientWidth: result.mainClientWidth,
          mainScrollWidth: result.mainScrollWidth,
          hash: result.hash,
          headings: result.headings,
        },
      }, null, 2));
    }

    console.log(JSON.stringify({
      viewport: width,
      result: 'pass',
      documentWidth: result.documentScrollWidth,
      mainWidth: result.mainScrollWidth,
      checkedElements: result.elements.length,
      browseLayout,
      route: result.hash,
    }));
  } finally {
    await context.close();
  }
}

(async () => {
  const { chromium } = await import('/tmp/mudaala-browser-test/node_modules/playwright/index.mjs');
  const browser = await chromium.launch({ headless: true });
  try {
    for (const route of routes) {
      for (const width of widths) await inspectRoute(browser, width, route);
    }
    console.log(`Mobile viewport overflow regression check passed for ${routes.length} views across ${widths.length} widths.`);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error('Mobile viewport overflow regression check failed:', error.stack || error);
  process.exitCode = 1;
});
