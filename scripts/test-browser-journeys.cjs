/**
 * Browser-level checks for high-value user journeys:
 * - Saved-search persistence across navigation and reload.
 * - Listing lifecycle and opening-hours persistence.
 * - Mobile cart interaction and navigation to Post while signed out.
 * - Authenticated My Business insights, reporting-period switching and mobile layout.
 *
 * Runs only against the disposable CI PostgreSQL database and local Next server.
 */
const base = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
const timeout = 20000;

function uniquePhone() {
  return '+2567' + String(Math.floor(10000000 + Math.random() * 89999999));
}

const reusableBrowserAccounts = {
  retailer: null,
  supplier: null,
};

// APIRequestContext and page contexts normally share cookies; explicitly syncing
// the registration cookie keeps authenticated browser journeys deterministic.
async function syncSessionCookie(context, response) {
  const headers = await response.headersArray();
  const setCookie = headers.find((header) => header.name.toLowerCase() === 'set-cookie' && /^mudaala_session=/i.test(header.value));
  if (!setCookie) return;
  const match = setCookie.value.match(/^mudaala_session=([^;]+)/i);
  if (!match) return;
  const secure = base.startsWith('https://');
  await context.addCookies([{ name: 'mudaala_session', value: match[1], url: base, httpOnly: true, secure, sameSite: secure ? 'None' : 'Lax' }]);
}

async function verifySavedSearch(browser) {
  const context = await browser.newContext({ viewport: { width: 1365, height: 900 } });
  // This journey verifies saved-search behavior, not first-run merchant
  // onboarding. Suppress the unrelated Shop Setup modal only in this isolated
  // disposable browser context so it cannot hide Browse controls from Playwright.
  await context.addInitScript(() => {
    try { localStorage.setItem('mudaala_shop_setup_dismissed', '1') } catch { /* storage may be unavailable */ }
  });
  const page = await context.newPage();
  const phone = uniquePhone();
  const searchTerm = 'browser persistence ' + Date.now();
  const searchName = 'Browser persistence ' + Date.now();

  try {
    const registration = await context.request.post(base + '/api/auth/register', {
      data: {
        phone,
        name: 'Browser Saved Search Tester',
        password: 'password321',
        country: 'UG',
        acceptTerms: true,
      },
      headers: { origin: base, referer: base + '/' },
      timeout,
    });
    if (registration.status() !== 201) {
      throw new Error('Could not create disposable browser-test account: HTTP ' + registration.status() + ' ' + (await registration.text()).slice(0, 200));
    }
    reusableBrowserAccounts.retailer = {
      phone,
      name: 'Browser Saved Search Tester',
      password: 'password321',
    };
    // APIRequestContext does not automatically guarantee that the page's browser
    // context receives the registration cookie; explicitly copy it before navigation.
    await syncSessionCookie(context, registration);

    // Register the profile-response waiter before navigation. A fresh user's
    // shop-setup query can resolve after the session button appears; checking
    // for the dialog too early lets it open underneath the test later.
    const profileResponsePromise = page.waitForResponse((response) => {
      return new URL(response.url()).pathname === '/api/profile';
    }, { timeout });
    const sessionResponsePromise = page.waitForResponse((response) => {
      return new URL(response.url()).pathname === '/api/auth/me';
    }, { timeout });
    await page.goto(base + '/#/browse', { waitUntil: 'domcontentloaded', timeout: 60000 });

    // Verify cookie-backed auth directly before waiting on the navigation label.
    // Otherwise a missing/expired session is hidden behind a generic UI timeout.
    const sessionResponse = await sessionResponsePromise;
    if (!sessionResponse.ok()) {
      throw new Error('Browser-test session request failed: HTTP ' + sessionResponse.status());
    }
    const sessionPayload = await sessionResponse.json();
    if (sessionPayload?.user?.name !== 'Browser Saved Search Tester') {
      throw new Error('Browser-test session did not resolve to the registered account');
    }

    const profileResponse = await profileResponsePromise;
    if (!profileResponse.ok()) {
      throw new Error('Browser-test profile request failed: HTTP ' + profileResponse.status());
    }
    // A fresh account can open the first-run Shop Setup modal as soon as the
    // profile query resolves. An aria-modal dialog removes the header from the
    // accessibility tree, so wait for either the dialog or account control,
    // then dismiss the dialog before querying controls behind it. A fixed
    // sleep races the profile query on slower CI workers.
    const shopSetupDialog = page.getByRole('dialog').filter({ hasText: /Welcome to Mudaala/i });
    const accountButton = page.getByRole('button', { name: /Browser Saved Search Tester/ });
    await shopSetupDialog.or(accountButton).first().waitFor({ state: 'visible', timeout });
    if (await shopSetupDialog.isVisible().catch(() => false)) {
      await shopSetupDialog.getByRole('button', { name: 'Later', exact: true }).click();
      await shopSetupDialog.waitFor({ state: 'hidden', timeout });
    }
    await accountButton.waitFor({ state: 'visible', timeout });
    // The first-run dialog can briefly race the header during profile hydration.
    // Wait for the actual Browse search control to be interactable after it closes.
    const browseSearch = page.getByRole('searchbox', { name: /search/i });
    if (await shopSetupDialog.isVisible().catch(() => false)) {
      await shopSetupDialog.getByRole('button', { name: 'Later', exact: true }).click();
      await shopSetupDialog.waitFor({ state: 'hidden', timeout });
    }
    await browseSearch.waitFor({ state: 'visible', timeout });

    // The public listings and shop-name search endpoints both cap queries at
    // 80 characters. The Browse field should enforce that same contract before
    // a buyer can submit a query the APIs will reject.
    await browseSearch.fill('');
    await browseSearch.focus();
    await page.keyboard.type('x'.repeat(100));
    const boundedSearch = await browseSearch.inputValue();
    if (boundedSearch.length !== 80) {
      throw new Error('Browse search input must stop at the 80-character API limit; received ' + boundedSearch.length);
    }

    // The discovery scope switcher keeps products/services, shops and suppliers
    // distinct without changing the existing public search contracts.
    await page.getByRole('button', { name: 'Shops', exact: true }).click();
    await page.getByRole('heading', { name: 'Browse shops', exact: true }).waitFor({ state: 'visible', timeout });
    await browseSearch.fill(searchTerm);
    await page.getByRole('button', { name: 'Suppliers', exact: true }).click();
    await page.getByRole('heading', { name: 'Find suppliers', exact: true }).waitFor({ state: 'visible', timeout });
    const supplierSearch = page.getByRole('textbox', { name: 'Search suppliers by business, product or area' });
    const preservedSupplierQuery = await supplierSearch.inputValue();
    if (preservedSupplierQuery !== searchTerm) {
      throw new Error('Supplier discovery must preserve the buyer search term; received ' + JSON.stringify(preservedSupplierQuery));
    }
    await page.evaluate(() => { window.location.hash = '#/browse' });
    await browseSearch.waitFor({ state: 'visible', timeout });

    // Give the saved search meaningful filters so Apply is verified as a
    // state-restoring action, not merely a navigation to Browse.
    await browseSearch.fill(searchTerm);
    await page.waitForTimeout(500); // matches the UI's 350 ms debounce

    const saveButton = page.getByRole('button', { name: /save (this )?search/i });
    try {
      await saveButton.waitFor({ state: 'visible', timeout });
    } catch (error) {
      const diagnostics = await page.evaluate(() => ({
        url: window.location.href,
        title: document.title,
        headings: Array.from(document.querySelectorAll('h1,h2,h3')).map(el => el.textContent?.trim()).filter(Boolean),
        buttons: Array.from(document.querySelectorAll('button')).filter(el => {
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        }).map(el => ({ text: el.innerText.trim(), ariaLabel: el.getAttribute('aria-label'), disabled: el.disabled })).slice(0, 60),
        bodyText: document.body.innerText.slice(0, 2500),
      }));
      console.error('Saved-search browser diagnostic:', JSON.stringify(diagnostics, null, 2));
      throw error;
    }
    try {
      // Keep the failure bounded and capture the actual hit target. A visible
      // button can still be blocked by a transparent overlay or another layer.
      await saveButton.click({ timeout: 6000 });
    } catch (error) {
      const diagnostics = await page.evaluate(() => ({
        url: window.location.href,
        title: document.title,
        headings: Array.from(document.querySelectorAll('h1,h2,h3,[role="heading"]'))
          .map(el => (el.textContent || '').trim()).filter(Boolean).slice(0, 30),
        dialogs: Array.from(document.querySelectorAll('[role="dialog"]'))
          .map(el => ({ text: (el.textContent || '').trim().slice(0, 500), visible: !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) })),
        buttons: Array.from(document.querySelectorAll('button')).map(el => {
          const rect = el.getBoundingClientRect();
          const x = rect.left + rect.width / 2;
          const y = rect.top + rect.height / 2;
          const hit = document.elementFromPoint(x, y);
          return {
            text: (el.innerText || '').trim().slice(0, 120),
            ariaLabel: el.getAttribute('aria-label'),
            disabled: el.disabled,
            visible: rect.width > 0 && rect.height > 0,
            rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
            pointerEvents: getComputedStyle(el).pointerEvents,
            hitTarget: hit ? {
              tag: hit.tagName,
              text: (hit.textContent || '').trim().slice(0, 120),
              ariaLabel: hit.getAttribute('aria-label'),
              className: typeof hit.className === 'string' ? hit.className.slice(0, 180) : '',            } : null,
          };
        }).filter(b => b.visible).slice(0, 80),
        bodyText: document.body.innerText.slice(0, 3000),
      }));
      console.error('Saved-search click diagnostic:', JSON.stringify(diagnostics, null, 2));
      throw error;
    }

    const dialog = page.getByRole('dialog');
    await dialog.waitFor({ state: 'visible', timeout });
    await dialog.getByLabel('Search name').fill(searchName);

    // Do not navigate away while the save mutation is still in flight. The
    // dialog only closes after the API confirms that the record was stored.
    const saveResponsePromise = page.waitForResponse((response) => {
      const request = response.request();
      return request.method() === 'POST'
        && new URL(response.url()).pathname === '/api/saved-searches';
    }, { timeout });
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    const saveResponse = await saveResponsePromise;
    if (saveResponse.status() !== 201) {
      throw new Error(`Saved-search creation failed: HTTP ${saveResponse.status()} ${(await saveResponse.text()).slice(0, 240)}`);
    }
    const savedPayload = await saveResponse.json();
    if (savedPayload?.search?.name !== searchName) {
      throw new Error('Saved-search creation response did not contain the new search');
    }
    await dialog.waitFor({ state: 'hidden', timeout });

    // The user-visible toast is not the proof. Verify the stored record through
    // the actual Saved searches page, then refresh to prove persistence.
    const savedListResponsePromise = page.waitForResponse((response) => {
      return response.request().method() === 'GET'
        && new URL(response.url()).pathname === '/api/saved-searches';
    }, { timeout });
    await page.goto(base + '/#/saved', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.locator('.mudaala-page[data-mudaala-view="saved"]').waitFor({ state: 'visible', timeout });
    const savedListResponse = await savedListResponsePromise;
    if (!savedListResponse.ok()) {
      throw new Error(`Saved-search list failed: HTTP ${savedListResponse.status()} ${(await savedListResponse.text()).slice(0, 240)}`);
    }
    const savedListPayload = await savedListResponse.json();
    if (!savedListPayload?.searches?.some((search) => search.name === searchName)) {
      throw new Error('Saved-search list did not contain the search just created');
    }
    await page.getByRole('heading', { name: /saved searches/i }).waitFor({ state: 'visible', timeout });
    await page.getByText(searchName, { exact: true }).waitFor({ state: 'visible', timeout });

    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.getByText(searchName, { exact: true }).waitFor({ state: 'visible', timeout });

    const row = page.locator('div.rounded-lg.border.bg-card.p-4').filter({ hasText: searchName });
    await row.getByRole('button', { name: /apply/i }).click();
    await page.waitForFunction(() => window.location.hash === '#/browse', null, { timeout });
    await page.getByRole('searchbox', { name: /search/i }).waitFor({ state: 'visible', timeout });
    const appliedSearchTerm = await page.getByRole('searchbox', { name: /search/i }).inputValue();
    if (appliedSearchTerm !== searchTerm) {
      throw new Error(`Saved-search Apply did not restore the search term: expected "${searchTerm}", received "${appliedSearchTerm}"`);
    }

    await page.goto(base + '/#/saved', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const savedRow = page.locator('div.rounded-lg.border.bg-card.p-4').filter({ hasText: searchName });
    // Capture the actual delete response as well as the rendered outcome. This
    // makes a server/database failure distinguishable from a stale UI row.
    const deleteResponsePromise = page.waitForResponse((response) => {
      const request = response.request();
      return request.method() === 'DELETE'
        && new URL(response.url()).pathname.startsWith('/api/saved-searches/');
    }, { timeout });
    await savedRow.getByRole('button', { name: /remove/i }).click();
    const deleteResponse = await deleteResponsePromise;
    const deleteBody = await deleteResponse.text();
    if (!deleteResponse.ok()) {
      throw new Error(`Saved-search deletion failed: HTTP ${deleteResponse.status()} ${deleteBody.slice(0, 500)}`);
    }
    await page.getByText('Saved search removed', { exact: true }).waitFor({ state: 'visible', timeout });
    await page.getByText(searchName, { exact: true }).waitFor({ state: 'detached', timeout });

    // Revisit after deletion; a local-only optimistic update must not pass.
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.getByText(searchName, { exact: true }).waitFor({ state: 'detached', timeout });

    console.log(JSON.stringify({
      savedSearchUI: 'pass',
      create: 'visible in Saved searches',
      reload: 'record persisted',
      apply: 'returned to Browse',
      remove: 'absent after reload',
    }, null, 2));
  } finally {
    await context.close();
  }
}


async function verifyBuyerBoards(browser) {
  const fixture = reusableBrowserAccounts.retailer;
  if (!fixture) throw new Error('Buyer Boards journey requires the disposable account created by the saved-search browser journey.');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(() => {
    try { localStorage.setItem('mudaala_shop_setup_dismissed', '1') } catch { /* storage may be unavailable */ }
  });
  const page = await context.newPage();

  try {
    const login = await context.request.post(base + '/api/auth/login', {
      data: { phone: fixture.phone, password: fixture.password },
      headers: { origin: base, referer: base + '/' },
      timeout,
    });
    if (login.status() !== 200) {
      throw new Error('Could not sign in for Buyer Boards browser test: HTTP ' + login.status());
    }
    await syncSessionCookie(context, login);

    const sessionResponsePromise = page.waitForResponse((response) => {
      return response.request().method() === 'GET'
        && new URL(response.url()).pathname === '/api/auth/me';
    }, { timeout });
    const profileResponsePromise = page.waitForResponse((response) => {
      return new URL(response.url()).pathname === '/api/profile';
    }, { timeout });
    await page.goto(base + '/#/browse', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const [sessionResponse, profileResponse] = await Promise.all([sessionResponsePromise, profileResponsePromise]);
    if (!sessionResponse.ok()) throw new Error('Buyer Boards session failed: HTTP ' + sessionResponse.status());
    if (!profileResponse.ok()) throw new Error('Buyer Boards profile request failed: HTTP ' + profileResponse.status());

    // The session and profile endpoints above are the authoritative auth checks.
    // First-run onboarding is optional and may not render for an account that has
    // already completed setup; do not wait for either UI branch to appear.
    const shopSetupDialog = page.getByRole('dialog').filter({ hasText: /Welcome to Mudaala/i });
    if (await shopSetupDialog.waitFor({ state: 'visible', timeout: 2500 }).then(() => true).catch(() => false)) {
      await shopSetupDialog.getByRole('button', { name: 'Later', exact: true }).click();
      await shopSetupDialog.waitFor({ state: 'hidden', timeout });
    }
    const browseSearch = page.getByRole('searchbox', { name: /search/i });
    await browseSearch.waitFor({ state: 'visible', timeout });

    const lovedToggle = page.getByRole('button', { name: /show your loved items/i });
    await lovedToggle.waitFor({ state: 'visible', timeout });
    await lovedToggle.click();
    await page.getByRole('button', { name: 'New board', exact: true }).waitFor({ state: 'visible', timeout });

    const createDialog = page.getByRole('dialog');
    const createResponsePromise = page.waitForResponse((response) => {
      return response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/api/boards';
    }, { timeout });
    await page.getByRole('button', { name: 'New board', exact: true }).click();
    await createDialog.waitFor({ state: 'visible', timeout });
    await createDialog.getByLabel('Board name').fill('Browser board ideas');
    await createDialog.getByRole('button', { name: 'Create board', exact: true }).click();
    const createResponse = await createResponsePromise;
    if (createResponse.status() !== 201) {
      throw new Error('Buyer Board creation failed: HTTP ' + createResponse.status() + ' ' + (await createResponse.text()).slice(0, 300));
    }
    await page.getByRole('button', { name: /Browser board ideas/ }).waitFor({ state: 'visible', timeout });
    await page.getByText('This board is empty', { exact: true }).waitFor({ state: 'visible', timeout });

    const renameResponsePromise = page.waitForResponse((response) => {
      return response.request().method() === 'PATCH'
        && new URL(response.url()).pathname.startsWith('/api/boards/');
    }, { timeout });
    await page.getByRole('button', { name: 'Rename', exact: true }).click();
    const renameDialog = page.getByRole('dialog');
    await renameDialog.getByLabel('Board name').fill('Browser board renamed');
    await renameDialog.getByRole('button', { name: 'Save name', exact: true }).click();
    const renameResponse = await renameResponsePromise;
    if (!renameResponse.ok()) {
      throw new Error('Buyer Board rename failed: HTTP ' + renameResponse.status() + ' ' + (await renameResponse.text()).slice(0, 300));
    }
    await page.getByRole('button', { name: /Browser board renamed/ }).waitFor({ state: 'visible', timeout });

    const deleteResponsePromise = page.waitForResponse((response) => {
      return response.request().method() === 'DELETE'
        && /^\/api\/boards\/[^/]+$/.test(new URL(response.url()).pathname);
    }, { timeout });
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    const deleteDialog = page.getByRole('dialog').filter({ hasText: /Delete this board\?/i });    await deleteDialog.waitFor({ state: 'visible', timeout });
    await deleteDialog.getByRole('button', { name: 'Delete board', exact: true }).click();
    const deleteResponse = await deleteResponsePromise;
    if (!deleteResponse.ok()) {
      throw new Error('Buyer Board deletion failed: HTTP ' + deleteResponse.status() + ' ' + (await deleteResponse.text()).slice(0, 300));
    }
    await page.getByRole('button', { name: 'New board', exact: true }).waitFor({ state: 'visible', timeout });
    await page.getByRole('button', { name: /Browser board renamed/ }).waitFor({ state: 'detached', timeout });

    const viewport = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    if (viewport.scrollWidth > viewport.width + 1) {
      throw new Error('Buyer Boards overflows the 390px mobile viewport: ' + JSON.stringify(viewport));
    }

    console.log(JSON.stringify({
      buyerBoardsBrowser: 'pass',
      create: 'private board created and selected',
      rename: 'board name persisted',
      delete: 'board removed without affecting Loved',
      emptyState: 'empty board remains accessible',
      mobile: '390px viewport, no horizontal overflow',
    }, null, 2));
  } finally {
    await context.close();
  }
}

async function verifyAccountDropdown(browser) {
  const fixture = reusableBrowserAccounts.retailer;
  if (!fixture) throw new Error('Account dropdown journey requires the disposable retailer account created by the saved-search browser journey.');
  const context = await browser.newContext({ viewport: { width: 1365, height: 900 } });
  const page = await context.newPage();

  try {
    const login = await context.request.post(base + '/api/auth/login', {
      data: { phone: fixture.phone, password: fixture.password },
      headers: { origin: base, referer: base + '/' },
      timeout,
    });
    if (login.status() !== 200) {
      throw new Error('Could not sign in for account-dropdown browser test: HTTP ' + login.status());
    }
    await syncSessionCookie(context, login);

    const profileResponsePromise = page.waitForResponse((response) => {
      return new URL(response.url()).pathname === '/api/profile';
    }, { timeout });
    await page.goto(base + '/#/browse', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const profileResponse = await profileResponsePromise;
    if (!profileResponse.ok()) {
      throw new Error('Account-dropdown profile request failed: HTTP ' + profileResponse.status());
    }

    // A newly registered disposable account can receive the first-run shop
    // setup prompt after its profile query resolves. Dismiss it before opening
    // the account menu so its modal overlay cannot intercept pointer events.
    const shopSetupDialog = page.getByRole('dialog').filter({ hasText: /Welcome to Mudaala/i });
    const sessionButton = page.locator('header button').filter({ hasText: fixture.name }).first();
    await shopSetupDialog.or(sessionButton).first().waitFor({ state: 'visible', timeout });
    if (await shopSetupDialog.isVisible().catch(() => false)) {
      await shopSetupDialog.getByRole('button', { name: 'Later', exact: true }).click();
      await shopSetupDialog.waitFor({ state: 'hidden', timeout });
    }
    await sessionButton.waitFor({ state: 'visible', timeout });

    // Desktop and narrow mobile widths exercise the same real Radix dropdown,
    // including its collision handling against the right edge of the viewport.
    for (const width of [1365, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await sessionButton.click();
      const menu = page.getByRole('menu');
      await menu.waitFor({ state: 'visible', timeout });

      for (const label of [
        'Profile',
        'Settings',
        'Help & support',
        'Sign out',
      ]) {
        await menu.getByRole('menuitem').filter({ hasText: label }).first().waitFor({ state: 'visible', timeout });
      }

      for (const removed of ['My Business', 'Messages', 'Notifications', 'Saved', 'View personal profile', 'My products', 'Partnerships', 'Become an MVP', 'Account & profile', 'Telegram bot']) {
        if (await menu.getByText(removed, { exact: true }).count()) {
          throw new Error('Legacy account-dropdown item is still visible: ' + removed);
        }
      }

      const bounds = await menu.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height };
      });
      if (bounds.left < -1 || bounds.right > width + 1 || bounds.top < -1 || bounds.bottom > 844 + 1) {
        throw new Error('Account dropdown is clipped or outside the ' + width + 'px viewport: ' + JSON.stringify(bounds));
      }

      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'hidden', timeout });
    }

    // Verify the personal-profile shortcut actually navigates, not merely renders.
    await sessionButton.click();
    const menu = page.getByRole('menu');
    await menu.waitFor({ state: 'visible', timeout });
    await menu.getByRole('menuitem', { name: 'Profile' }).click();
    await page.waitForFunction(() => window.location.hash === '#/account', null, { timeout });

    console.log(JSON.stringify({
      accountDropdown: 'pass',
      viewports: 'desktop 1365px, mobile 390px and narrow mobile 320px',
      contents: 'only Profile, Settings, Help & support and Sign out; primary destinations remain in navigation',
      positioning: 'menu remains fully inside each viewport',
      navigation: 'personal profile shortcut opens the account view',
    }, null, 2));
  } finally {
    await context.close();
  }
}

async function verifyTelegramMiniAppJourney(browser) {
  const fixture = reusableBrowserAccounts.retailer;
  if (!fixture) throw new Error('Telegram Mini App journey requires the disposable retailer account created by the saved-search browser journey.');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
  const page = await context.newPage();
  const shopName = 'Telegram Mini App Shop ' + Date.now();

  try {
    await page.goto(base + '/telegram', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.getByRole('button', { name: /Browse Mudaala without an account/i }).click();
    await page.waitForFunction(() => window.location.hash === '#/browse', null, { timeout });
    await page.getByRole('searchbox', { name: /search/i }).waitFor({ state: 'visible', timeout });

    await page.goto(base + '/telegram', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.getByRole('button', { name: 'Sign in here', exact: true }).click();
    await page.getByLabel('Ugandan phone number').fill(fixture.phone);
    await page.getByLabel('Password', { exact: true }).fill(fixture.password);
    const loginResponsePromise = page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/auth/login', { timeout });
    await page.getByRole('button', { name: 'Sign in and connect Telegram', exact: true }).click();
    const loginResponse = await loginResponsePromise;
    if (loginResponse.status() !== 200) throw new Error('Mini App sign-in failed: HTTP ' + loginResponse.status() + ' ' + (await loginResponse.text()).slice(0, 300));
    const loginPayload = await loginResponse.json();
    const userId = loginPayload?.user?.id;
    if (!userId) throw new Error('Mini App sign-in did not return the existing Mudaala account id');

    await page.getByLabel('Shop name').waitFor({ state: 'visible', timeout });
    await page.getByLabel('Shop name').fill(shopName);
    await page.locator('select').nth(0).selectOption('textiles-clothing');
    await page.locator('select').nth(1).selectOption('Kampala');
    await page.getByPlaceholder('e.g. Ntinda').fill('Ntinda');
    const profileSavePromise = page.waitForResponse((response) => response.request().method() === 'PUT' && new URL(response.url()).pathname === '/api/profile', { timeout });
    await page.getByRole('button', { name: 'Create my shop', exact: true }).click();
    const profileSave = await profileSavePromise;
    if (profileSave.status() !== 200) throw new Error('Telegram Mini App shop creation failed: HTTP ' + profileSave.status() + ' ' + (await profileSave.text()).slice(0, 500));
    const profilePayload = await profileSave.json();
    if (profilePayload?.profile?.businessName !== shopName || !/[A-Z]{2}-\d{4}/.test(profilePayload?.profile?.shopCode || '')) {
      throw new Error('Mini App shop creation did not return the saved shop identity and MU-CODE: ' + JSON.stringify({ businessName: profilePayload?.profile?.businessName, shopCode: profilePayload?.profile?.shopCode }));
    }
    await page.getByRole('heading', { name: shopName, exact: true }).waitFor({ state: 'visible', timeout });
    await page.getByText(profilePayload.profile.shopCode, { exact: true }).waitFor({ state: 'visible', timeout });
    await page.getByRole('button', { name: 'Browse', exact: true }).waitFor({ state: 'visible', timeout });

    const publicShopResponse = await context.request.get(base + '/api/shops/' + encodeURIComponent(userId), { headers: { origin: base, referer: base + '/' }, timeout });
    if (!publicShopResponse.ok()) throw new Error('Telegram-created shop is not publicly discoverable: HTTP ' + publicShopResponse.status() + ' ' + (await publicShopResponse.text()).slice(0, 300));
    const publicShopPayload = await publicShopResponse.json();
    if (publicShopPayload?.shop?.name !== shopName) throw new Error('Public shop API did not return the newly created Mudaala shop name');

    const viewport = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }));
    if (viewport.scrollWidth > viewport.width + 1) throw new Error('Telegram Mini App shop setup/dashboard overflows mobile viewport: ' + JSON.stringify(viewport));
    console.log(JSON.stringify({
      telegramMiniApp: 'pass (existing account sign-in, shop creation and dashboard)',
      guestDiscovery: 'pass (Browse opens without account creation)',
      canonicalShop: 'pass (existing profile API and MU-CODE)',
      publicShop: 'pass (new shop resolves through public shop API)',
      mobile: 'pass (390px viewport, no horizontal overflow)',
    }, null, 2));
  } finally {
    await context.close();  }
}

async function verifyListingLifecycle(browser) {
  const [{ PrismaClient }, { PrismaPg }] = await Promise.all([
    import('@prisma/client'),
    import('@prisma/adapter-pg'),
  ])
  if (!process.env.DATABASE_URL) throw new Error('Listing browser fixture requires the disposable CI DATABASE_URL')
  const fixtureDb = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 3 }),
  })
  const context = await browser.newContext({ viewport: { width: 1365, height: 900 } });
  const page = await context.newPage();
  const browserConsoleErrors = [];
  const browserPageErrors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') browserConsoleErrors.push(message.text().slice(0, 500));
  });
  page.on('pageerror', (error) => browserPageErrors.push(String(error.message).slice(0, 500)));
  const phone = uniquePhone();
  const title = 'Browser lifecycle ' + Date.now();
  const editedTitle = title + ' edited';

  try {
    const registration = await context.request.post(base + '/api/auth/register', {
      data: {
        phone,
        name: 'Browser Listing Lifecycle Tester',
        password: 'password321',
        country: 'UG',
        acceptTerms: true,
      },
      headers: { origin: base, referer: base + '/' },
      timeout,
    });
    if (registration.status() !== 201) {
      throw new Error('Could not create listing-lifecycle account: HTTP ' + registration.status() + ' ' + (await registration.text()).slice(0, 200));
    }
    reusableBrowserAccounts.supplier = {
      phone,
      name: 'Browser Listing Lifecycle Tester',
      password: 'password321',
    };

    await syncSessionCookie(context, registration);

    // Give this disposable seller a named shop so the public Browse rail can
    // render its QR code. This uses the same profile API as the seller form.
    const profileSave = await context.request.put(base + '/api/profile', {
      data: {
        businessName: 'Browser Lifecycle Shop',
        photoUrl: null,
        coverPhotoUrl: base + '/logo.svg',
        category: null,
        description: 'Temporary browser regression fixture for public shop QR rendering.',
        // New listings inherit their location from the saved shop profile;
        // the publish form intentionally no longer asks for a separate district.
        county: 'Kampala',
        area: 'Ntinda',
        phone,
        whatsapp: null,
        hours: null,
      },
      headers: { origin: base, referer: base + '/' },
      timeout,
    });
    if (profileSave.status() !== 200) {
      throw new Error('Could not create disposable named shop profile: HTTP ' + profileSave.status());
    }
    const savedProfilePayload = await profileSave.json();
    const publicShopCode = savedProfilePayload?.profile?.shopCode;
    if (!publicShopCode) throw new Error('Listing lifecycle shop did not receive its public MU-CODE');

    const sessionResponsePromise = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/auth/me' && response.request().method() === 'GET', { timeout });
    const profileResponsePromise = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/profile' && response.request().method() === 'GET', { timeout });
    await page.goto(base + '/#/publish', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const [sessionResponse, profileResponse] = await Promise.all([sessionResponsePromise, profileResponsePromise]);
    if (!sessionResponse.ok()) throw new Error('Listing-lifecycle session request failed: HTTP ' + sessionResponse.status());
    if (!profileResponse.ok()) throw new Error('Listing-lifecycle profile request failed: HTTP ' + profileResponse.status());
    const sessionPayload = await sessionResponse.json();
    if (sessionPayload.user?.name !== 'Browser Listing Lifecycle Tester') throw new Error('Listing-lifecycle browser session did not resolve to the expected seller');
    try {
      await page.locator('header').getByText('Browser Listing Lifecycle Tester', { exact: true }).waitFor({ state: 'visible', timeout });
    } catch (error) {
      const diagnostic = await page.evaluate(() => ({ url: window.location.href, headings: Array.from(document.querySelectorAll('h1,h2,h3')).map((element) => (element.textContent || '').trim()).filter(Boolean).slice(0, 30), bodyText: document.body.innerText.slice(0, 2500) }));
      throw new Error('Listing-lifecycle signed-in header did not render: ' + JSON.stringify(diagnostic) + '; original: ' + String(error));
    }
    await page.waitForTimeout(100);

    const setupDialog = page.getByRole('dialog').filter({ hasText: /Welcome to Mudaala/i });
    await setupDialog.waitFor({ state: 'visible', timeout })
    await setupDialog.getByText(/Notification setup is required to complete your shop/i).waitFor({ state: 'visible', timeout })
    // Permission may already be granted for this browser profile; the
    // control then correctly changes its label to Finish setup. A denied
    // browser permission exposes the recovery instructions instead.
    const notificationAction = setupDialog.getByRole('button', {
      name: /^(Turn on phone alerts|Finish setup|How to allow|Send test|I saw the alert|Turn off|Retry setup)$/,
    })
    if (await notificationAction.count() === 0) {
      // Unsupported browsers and environments without configured VAPID keys
      // intentionally show a status/recovery message instead of an enable
      // control. They must still remain behind the non-dismissible shop gate.
      await setupDialog.getByText(
        /This browser cannot show Mudaala device alerts|On iPhone or iPad, open Mudaala|Mudaala cannot confirm the secure push setup right now/i,
      ).waitFor({ state: 'visible', timeout })
    } else {
      await notificationAction.first().waitFor({ state: 'visible', timeout })
    }
    if (await setupDialog.getByRole('button', { name: 'Later', exact: true }).count()) {
      throw new Error('Retail shop notification gate unexpectedly exposes a Later escape')
    }
    await page.keyboard.press('Escape')
    await setupDialog.waitFor({ state: 'visible', timeout })

    // This listing-lifecycle journey is not a real-device push test. Seed the
    // persisted acknowledgement after proving the gate blocks, then continue
    // testing listing workflows without a VAPID service provider dependency.
    const acknowledgedAt = new Date()
    await fixtureDb.pushSubscription.create({
      data: {
        userId: sessionPayload.user.id,
        endpoint: 'https://push-fixture.invalid/listing-' + Date.now() + '-' + Math.random().toString(36).slice(2),
        p256dh: 'A'.repeat(87),
        auth: 'B'.repeat(22),
        testPushAcceptedAt: acknowledgedAt,
        testPushAcknowledgedAt: acknowledgedAt,
        userAgent: 'Mudaala listing browser fixture',
      },
    })
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 })
    const acknowledgedSetupDialog = page.getByRole('dialog').filter({ hasText: /Welcome to Mudaala/i })
    await acknowledgedSetupDialog.waitFor({ state: 'visible', timeout })
    await acknowledgedSetupDialog.getByRole('button', { name: 'Later', exact: true }).click()
    await acknowledgedSetupDialog.waitFor({ state: 'hidden', timeout })

    await page.locator('#p-product-type').fill('Scrap & Recyclables · General category');
    await page.locator('#p-title').fill(title);
    await page.locator('#p-desc').fill('Temporary regression fixture for listing creation, editing, and deletion.');
    await page.locator('#p-price').fill('20000');
    await page.locator('#p-unit').fill('kg');
    await page.locator('#p-phone').fill(phone);
    await page.locator('#p-wa').fill(phone);

    const photoTips = page.getByRole('note', { name: 'Tips for better listing photos' });
    await photoTips.waitFor({ state: 'visible', timeout });
    for (const tip of ['bright, even lighting', 'Show the whole item', 'simple background', 'different angles']) {
      if (!(await photoTips.innerText()).toLowerCase().includes(tip.toLowerCase())) {
        throw new Error('Listing photo guidance is missing the tip: ' + tip);
      }
    }

    // Upload two tiny, valid PNG fixtures through the actual photo picker so
    // this journey covers durable URL assignment and the product gallery.
    const galleryInput = page.locator('input[type="file"][accept="image/*"]:not([capture])');
    const photoOne = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jZr8AAAAASUVORK5CYII=', 'base64');
    const photoTwo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC', 'base64');
    await galleryInput.setInputFiles({ name: 'listing-photo-one.png', mimeType: 'image/png', buffer: photoOne });
    await page.waitForFunction(() => document.querySelectorAll('img[alt="Listing photo"]').length >= 1, null, { timeout });
    await galleryInput.setInputFiles({ name: 'listing-photo-two.png', mimeType: 'image/png', buffer: photoTwo });
    await page.waitForFunction(() => document.querySelectorAll('img[alt="Listing photo"]').length >= 2, null, { timeout });

    // Attach rejection handling immediately: otherwise the response wait can
    // time out while Playwright is still waiting for the Publish button click,
    // causing Node to report an unhandled rejection before diagnostics run.
    const createResponsePromise = page.waitForResponse((response) => {
      return response.request().method() === 'POST'
        && new URL(response.url()).pathname === '/api/listings';
    }, { timeout }).then(
      (response) => ({ response }),
      (error) => ({ error }),
    );
    let publishClickError;
    try {
      await page.locator('#p-title').locator('xpath=ancestor::form').getByRole('button', { name: /^Post ad$/i }).click({ timeout: 6000 });
    } catch (error) {
      publishClickError = error;
    }
    const createResult = await createResponsePromise;
    let createResponse;
    if (createResult.error) {
      // A form-level Zod rejection intentionally prevents the API request. If
      // the browser journey times out, capture the visible validation state so
      // the next CI run identifies the missing/invalid field instead of only
      // reporting a generic waitForResponse timeout.
      const diagnostics = await page.evaluate(() => ({
        url: window.location.href,
        title: document.title,
        alerts: Array.from(document.querySelectorAll('[role="alert"]')).map(el => (el.textContent || '').trim()).filter(Boolean),
        fields: Array.from(document.querySelectorAll('#p-title,#p-desc,#p-price,#p-compare,#p-qty,#p-phone,#p-wa,#p-product-type,#p-unit,#p-county')).map(el => ({
          id: el.id,
          value: 'value' in el ? el.value : (el.textContent || '').trim(),
          invalid: el.getAttribute('aria-invalid'),
          required: 'required' in el ? el.required : false,
        })),
        visibleErrors: Array.from(document.querySelectorAll('p,span,div')).filter(el => {
          const text = (el.textContent || '').trim();
          return text.length > 0 && text.length < 180 && /choose a category|choose the unit|price must|quantity must|phone number|at least 4 characters|at least 20 characters|choose your district|negotiable/i.test(text);
        }).map(el => (el.textContent || '').trim()).slice(-30),
        bodyText: document.body.innerText.slice(-3500),
      }));
      diagnostics.publishClickError = publishClickError ? publishClickError.message : null;
      diagnostics.browserConsoleErrors = browserConsoleErrors;
      diagnostics.browserPageErrors = browserPageErrors;
      console.error('Listing publish browser diagnostic:', JSON.stringify(diagnostics, null, 2));
      throw new Error('No POST /api/listings response was observed: ' + createResult.error.message);
    }
    createResponse = createResult.response;
    if (publishClickError) throw publishClickError;
    const createBody = await createResponse.text();
    if (createResponse.status() !== 201) {
      throw new Error('Listing creation failed: HTTP ' + createResponse.status() + ' ' + createBody.slice(0, 500));
    }
    const createdListing = JSON.parse(createBody)?.listing;
    if (createdListing?.county !== 'Kampala' || createdListing?.area !== 'Ntinda') {
      throw new Error('New listing did not inherit the saved shop location: ' + JSON.stringify({
        expected: { county: 'Kampala', area: 'Ntinda' },
        actual: { county: createdListing?.county ?? null, area: createdListing?.area ?? null },
      }));
    }
    await page.waitForFunction(() => window.location.hash.startsWith('#/listing/'), null, { timeout });
    await page.getByText(title, { exact: true }).waitFor({ state: 'visible', timeout });

    // Verify the canonical public shop-code page, not only the in-app shop API.
    // This seller intentionally has no profile photo but does have a cover image.
    const listingRoute = new URL(page.url()).hash;
    const publicShopResponse = await context.request.get(base + '/s/' + encodeURIComponent(publicShopCode), {
      headers: { origin: base, referer: base + '/' },      timeout,
    });
    if (!publicShopResponse.ok()) throw new Error('Public MU-CODE shop page failed: HTTP ' + publicShopResponse.status());
    await page.goto(base + '/s/' + encodeURIComponent(publicShopCode), { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.getByRole('heading', { name: 'Browser Lifecycle Shop', exact: true }).waitFor({ state: 'visible', timeout });
    const fallbackAvatar = page.locator('img[alt="Browser Lifecycle Shop shop photo"]');
    await fallbackAvatar.waitFor({ state: 'visible', timeout });
    if (!(await fallbackAvatar.evaluate((image) => image.complete && image.naturalWidth > 0))) {
      throw new Error('Public MU-CODE page did not render the cover image as its profile-photo fallback');
    }
    // Native datalist suggestions expose the input as a labelled combobox in
    // browser accessibility trees; locate by its stable visible label instead
    // of assuming the old searchbox role.
    const shopSearch = page.getByLabel('Search this shop');
    await shopSearch.fill(title);
    await page.getByText('1 of 1', { exact: true }).waitFor({ state: 'visible', timeout });
    await page.getByText(title, { exact: true }).waitFor({ state: 'visible', timeout });
    await shopSearch.fill('no matching browser product');
    await page.getByText('No exact match in this shop.', { exact: true }).waitFor({ state: 'visible', timeout });
    await page.getByRole('link', { name: /Ask this shop about/ }).waitFor({ state: 'visible', timeout });
    const publicMobileViewport = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }));
    if (publicMobileViewport.scrollWidth > publicMobileViewport.width + 1) {
      throw new Error('Public MU-CODE shop page overflows mobile viewport: ' + JSON.stringify(publicMobileViewport));
    }
    await page.goto(base + '/' + listingRoute, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.getByText(title, { exact: true }).waitFor({ state: 'visible', timeout });


    const gallery = page.locator('[aria-roledescription="carousel"]');
    const gallerySection = gallery.locator('xpath=..');
    await gallery.waitFor({ state: 'visible', timeout });
    // The in-app gallery must reset to photo one when navigation changes listings.
    await gallerySection.getByText('1 / 2', { exact: true }).waitFor({ state: 'visible', timeout });
    await gallerySection.getByRole('button', { name: 'Next product photo' }).click();
    await gallerySection.getByText('2 / 2', { exact: true }).waitFor({ state: 'visible', timeout });
    await gallerySection.getByRole('button', { name: 'Previous product photo' }).click();
    await gallerySection.getByText('1 / 2', { exact: true }).waitFor({ state: 'visible', timeout });

    // Recheck the gallery controls at a phone width, and ensure the page itself
    // does not gain horizontal overflow while the image is shown.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(100);
    const mobileGallery = await page.evaluate(() => ({
      viewportWidth: document.documentElement.clientWidth,
      pageWidth: document.documentElement.scrollWidth,
    }));
    if (mobileGallery.pageWidth > mobileGallery.viewportWidth + 1) {
      throw new Error('Listing photo gallery introduced mobile horizontal overflow: ' + JSON.stringify(mobileGallery));
    }
    await gallerySection.getByRole('button', { name: 'Next product photo' }).click();
    await page.getByText('2 / 2', { exact: true }).waitFor({ state: 'visible', timeout });

    // The public share page must use the same uncropped, arrow-based gallery.
    const listingHash = new URL(page.url()).hash;
    const publicListingId = listingHash.match(/^#\/listing\/([^/?#]+)/)?.[1];
    if (!publicListingId) throw new Error('Could not read the published listing id from the app URL: ' + listingHash);
    await page.goto(base + '/l/' + encodeURIComponent(publicListingId), { waitUntil: 'domcontentloaded', timeout: 60000 });
    const publicGallery = page.locator('[aria-roledescription="carousel"]');
    const publicGallerySection = publicGallery.locator('xpath=..');
    await publicGallery.waitFor({ state: 'visible', timeout });
    await publicGallerySection.getByRole('button', { name: 'Next product photo' }).click();
    // The public gallery counter is rendered as a sibling of the carousel,
    // rather than inside its immediate parent section.
    await page.getByText('2 / 2', { exact: true }).waitFor({ state: 'visible', timeout });
    const publicPhotoFit = await publicGallery.locator('img').first().evaluate((img) => getComputedStyle(img).objectFit);
    if (publicPhotoFit !== 'contain') throw new Error('Public product gallery must show the whole photo; object-fit was ' + publicPhotoFit);
    await publicGallerySection.getByRole('button', { name: 'Previous product photo' }).click();
    await page.getByText('1 / 2', { exact: true }).waitFor({ state: 'visible', timeout });

    // Public product pages now route buyers into Mudaala's native enquiry
    // experience instead of exposing direct phone/WhatsApp contact actions.
    const enquiryLinks = page.getByRole('link', { name: 'Ask the shop', exact: true });
    const enquiryLink = enquiryLinks.first();
    await enquiryLink.waitFor({ state: 'visible', timeout });
    const enquiryHref = await enquiryLink.getAttribute('href');
    if (enquiryHref !== '/#/listing/' + encodeURIComponent(publicListingId)) {
      throw new Error('Public Ask the shop action did not point to the matching Mudaala listing: ' + enquiryHref);
    }

    // The responsive mobile action bar intentionally repeats the same buyer
    // action so it stays reachable while scrolling the listing. Verify both
    // links keep the same listing context and that the map shortcut is present.
    const stickyEnquiryLink = enquiryLinks.nth(1);
    await stickyEnquiryLink.waitFor({ state: 'visible', timeout });
    if (await stickyEnquiryLink.getAttribute('href') !== enquiryHref) {
      throw new Error('Sticky mobile Ask the shop action lost the current listing context');
    }
    const stickyMapLink = page.getByRole('link', { name: 'Map', exact: true });
    await stickyMapLink.waitFor({ state: 'visible', timeout });
    const stickyMapHref = await stickyMapLink.getAttribute('href');
    if (!stickyMapHref || !stickyMapHref.startsWith('https://www.google.com/maps/search/')) {
      throw new Error('Sticky mobile map action did not open Google Maps: ' + stickyMapHref);
    }
    if (await page.getByRole('button', { name: 'Show number', exact: true }).count()) {
      throw new Error('Public product page must not expose the legacy Show number action');
    }
    if (await page.getByRole('link', { name: 'WhatsApp', exact: true }).count()) {
      throw new Error('Public product page must not expose a direct WhatsApp contact action');
    }

    // The shop link must lead to the actual shop route, not a dead button.
    // Use the stable destination contract rather than localized accessible copy.
    // A listing can expose both the seller identity link and its explicit shop action.
    // Both share the same valid destination; use the first visible route link for this journey.
    const shopLink = page.locator('a[href^="/#/shop/"]').first();
    const shopHref = await shopLink.getAttribute('href');
    if (!shopHref || !/^\/#\/shop\/[^/]+$/.test(shopHref)) throw new Error('Public shop link is malformed: ' + shopHref);
    await shopLink.click();
    await page.waitForFunction(() => window.location.hash.startsWith('#/shop/'), null, { timeout });
    await page.goBack({ waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.getByRole('link', { name: 'Ask the shop', exact: true }).first().waitFor({ state: 'visible', timeout });

    // The gallery journey deliberately switches to a phone viewport. Restore
    // desktop width before testing the featured-shop rail, which is hidden on phones.
    await page.setViewportSize({ width: 1365, height: 900 });
    // At desktop widths the featured-shop rail rotates among eligible shops
    // represented by current public results. Do not hard-code which shop wins:
    // the global 30-minute rotation bucket can legitimately select another.
    // Verify the chosen shop's accessible label matches the card heading and
    // that the QR SVG renders; the pure rotation policy has separate tests.
    await page.goto(base + '/#/browse', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const featuredShop = page.locator('aside[aria-label="Featured shops and sponsored promotions"]');
    await featuredShop.waitFor({ state: 'visible', timeout });
    const shopQr = featuredShop.getByRole('img', { name: /^QR code for .+'s shop$/ });
    await shopQr.waitFor({ state: 'visible', timeout });
    const qrLabel = await shopQr.getAttribute('aria-label');
    const featuredShopName = qrLabel?.replace(/^QR code for (.*)'s shop$/, '$1');
    if (!featuredShopName) throw new Error('Featured shop QR has no shop-specific accessible label');
    await featuredShop.getByRole('heading', { name: featuredShopName, exact: true }).waitFor({ state: 'visible', timeout });
    const qrShape = await shopQr.evaluate((svg) => ({
      viewBox: svg.getAttribute('viewBox'),
      hasPath: Boolean(svg.querySelector('path')),
    }));
    if (!qrShape.viewBox || !qrShape.hasPath) {
      throw new Error('Featured shop QR did not render a scannable SVG: ' + JSON.stringify(qrShape));
    }

    await page.goto(base + '/#/my-listings', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.getByRole('heading', { name: /my listings/i }).waitFor({ state: 'visible', timeout });
    const listingCard = () => page.getByTestId('listing-workspace-row').filter({ hasText: editedTitle });
    const originalCard = page.getByTestId('listing-workspace-row').filter({ hasText: title });
    await originalCard.waitFor({ state: 'visible', timeout });
    await originalCard.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.waitForFunction(() => window.location.hash.startsWith('#/edit/'), null, { timeout });
    await page.locator('#e-title').waitFor({ state: 'visible', timeout });
    await page.locator('#e-title').fill(editedTitle);
    await page.locator('#e-desc').fill('Updated regression fixture proving the edit journey persists.');
    const editResponsePromise = page.waitForResponse((response) => {
      return response.request().method() === 'PATCH'
        && new URL(response.url()).pathname.startsWith('/api/listings/');
    }, { timeout });
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    const editResponse = await editResponsePromise;
    const editBody = await editResponse.text();
    if (!editResponse.ok()) {
      throw new Error('Listing edit failed: HTTP ' + editResponse.status() + ' ' + editBody.slice(0, 500));
    }
    await page.waitForFunction(() => window.location.hash.startsWith('#/listing/'), null, { timeout });
    await page.getByText(editedTitle, { exact: true }).waitFor({ state: 'visible', timeout });

    // Regression: the public Browse feed must use two columns on narrow phones.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(base + '/#/browse', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const resultsGrid = page.getByTestId('listing-results-grid');
    await resultsGrid.waitFor({ state: 'visible', timeout });
    // Browse's unfiltered discovery view splits listings into category shelves.
    // Only the first shelf uses listing-results-grid; later shelves use
    // listing-feed-grid. Search/filter results use listing-results-grid alone.
    // Search every product grid, not the featured-shop rail or only shelf one.
    const editedListingGrid = page
      .locator('[data-testid="listing-results-grid"], [data-testid="listing-feed-grid"]')
      .filter({ hasText: editedTitle })
      .first();
    await editedListingGrid.getByText(editedTitle, { exact: true }).waitFor({ state: 'visible', timeout });
    const mobileGrid = await resultsGrid.evaluate((element) => ({
      columns: getComputedStyle(element).gridTemplateColumns.split(' ').length,
      width: element.getBoundingClientRect().width,
      viewportWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    if (mobileGrid.columns !== 2) throw new Error('Browse must show two product columns on a 390px phone: ' + JSON.stringify(mobileGrid));
    if (mobileGrid.scrollWidth > mobileGrid.viewportWidth + 1) throw new Error('Browse grid overflows the mobile viewport: ' + JSON.stringify(mobileGrid));

    await page.goto(base + '/#/my-listings', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.getByRole('heading', { name: /my listings/i }).waitFor({ state: 'visible', timeout });
    const card = listingCard();
    await card.waitFor({ state: 'visible', timeout });
    await card.locator('summary').click();
    await card.getByRole('button', { name: /delete/i }).click();
    const confirmation = page.getByRole('alertdialog');
    await confirmation.waitFor({ state: 'visible', timeout });
    const deleteResponsePromise = page.waitForResponse((response) => {
      return response.request().method() === 'DELETE'
        && new URL(response.url()).pathname.startsWith('/api/listings/');
    }, { timeout });
    await confirmation.getByRole('button', { name: /delete/i }).click();
    const deleteResponse = await deleteResponsePromise;
    const deleteBody = await deleteResponse.text();
    if (!deleteResponse.ok()) {
      throw new Error('Listing deletion failed: HTTP ' + deleteResponse.status() + ' ' + deleteBody.slice(0, 500));
    }
    await card.waitFor({ state: 'detached', timeout });    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.getByText(editedTitle, { exact: true }).waitFor({ state: 'detached', timeout });

    console.log(JSON.stringify({
      publicShopCodePage: 'pass (cover fallback, real product search and mobile layout)',
      listingLifecycle: 'pass',
      create: 'listing published and opened',
      edit: 'updated title persisted',
      delete: 'listing absent after reload',
    }, null, 2));
  } finally {
    await context.close();
    await fixtureDb.$disconnect();
  }
}

async function verifyOpeningHoursSchedule(browser) {
  const [{ PrismaClient }, { PrismaPg }] = await Promise.all([
    import('@prisma/client'),
    import('@prisma/adapter-pg'),
  ])
  if (!process.env.DATABASE_URL) throw new Error('Opening-hours browser fixture requires the disposable CI DATABASE_URL')
  const fixtureDb = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 3 }),
  })
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const phone = uniquePhone();
  const expectedHours = 'Mon, Wed, 8:30 am - 6:00 pm';

  try {
    const registration = await context.request.post(base + '/api/auth/register', {
      data: {
        phone,
        name: 'Browser Opening Hours Tester',
        password: 'password321',
        country: 'UG',
        acceptTerms: true,
      },
      headers: { origin: base, referer: base + '/' },
      timeout,
    });
    if (registration.status() !== 201) {
      throw new Error('Could not create disposable opening-hours account: HTTP ' + registration.status());
    }
    await syncSessionCookie(context, registration);

    const sessionResponsePromise = page.waitForResponse((response) => {
      const url = new URL(response.url())
      return url.pathname === '/api/auth/me' && response.request().method() === 'GET'
    }, { timeout })
    const profileResponsePromise = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/api/profile' && response.request().method() === 'GET';
    }, { timeout });
    await page.goto(base + '/#/account', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const [sessionResponse, profileResponse] = await Promise.all([sessionResponsePromise, profileResponsePromise])
    if (!sessionResponse.ok()) throw new Error('Opening-hours session request failed: HTTP ' + sessionResponse.status())
    const sessionPayload = await sessionResponse.json()
    if (!sessionPayload.user?.id || sessionPayload.user?.name !== 'Browser Opening Hours Tester') {
      throw new Error('Opening-hours browser session did not resolve to the expected account')
    }
    if (!profileResponse.ok()) throw new Error('Opening-hours profile request failed: HTTP ' + profileResponse.status());

    // A new account is a buyer by default: it must not be pushed into shop
    // onboarding merely because it has no BusinessProfile.
    await page.getByText('Your Mudaala account', { exact: true }).waitFor({ state: 'visible', timeout });
    const shopSetupDialog = page.getByRole('dialog').filter({ hasText: /Welcome to Mudaala/i });
    if (await shopSetupDialog.isVisible().catch(() => false)) {
      throw new Error('A buyer without a shop was incorrectly shown merchant onboarding');
    }

    // Shop creation is an explicit buyer choice. Exercise the real form
    // submit path, not just the profile API, before testing merchant onboarding.
    await page.getByRole('button', { name: /Create a shop/i }).click();
    await page.getByRole('heading', { name: 'Create your shop', exact: true }).waitFor({ state: 'visible', timeout });
    await page.locator('#bp-name').fill('Browser Opening Hours Shop ' + phone.slice(-4));
    const createShopResponsePromise = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/api/profile' && response.request().method() === 'PUT';
    }, { timeout });
    await page.getByRole('button', { name: 'Create shop', exact: true }).click();
    const createShopResponse = await createShopResponsePromise;
    if (!createShopResponse.ok()) {
      throw new Error('Could not create the optional browser-test shop through the UI: HTTP ' + createShopResponse.status() + ' ' + (await createShopResponse.text()).slice(0, 300));
    }
    await page.getByText('Shop saved', { exact: false }).waitFor({ state: 'visible', timeout });

    const reloadCreatedProfilePromise = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/api/profile' && response.request().method() === 'GET';
    }, { timeout });
    await page.reload({ waitUntil: 'domcontentloaded', timeout });
    const reloadCreatedProfile = await reloadCreatedProfilePromise;
    if (!reloadCreatedProfile.ok()) throw new Error('Reloading the newly created shop failed: HTTP ' + reloadCreatedProfile.status());

    // Creating the first retail shop activates the mandatory phone-alert gate.
    // It must not offer a "Later" escape until a device has acknowledged alerts.
    const requiredSetupDialog = page.getByRole('dialog').filter({ hasText: /Welcome to Mudaala/i });
    await requiredSetupDialog.waitFor({ state: 'visible', timeout });
    await requiredSetupDialog.getByText(/Notification setup is required to complete your shop/i).waitFor({ state: 'visible', timeout });
    if (await requiredSetupDialog.getByRole('button', { name: 'Later', exact: true }).count()) {
      throw new Error('Retail shop notification gate unexpectedly exposes a Later escape after profile creation');
    }
    await page.keyboard.press('Escape');
    await requiredSetupDialog.waitFor({ state: 'visible', timeout });

    // Acknowledge a disposable test-device push subscription so this browser
    // journey can continue without contacting a real VAPID service.
    const acknowledgedAt = new Date();
    await fixtureDb.pushSubscription.create({
      data: {
        userId: sessionPayload.user.id,
        endpoint: 'https://push-fixture.invalid/opening-hours-' + Date.now() + '-' + Math.random().toString(36).slice(2),
        p256dh: 'A'.repeat(87),
        auth: 'B'.repeat(22),
        testPushAcceptedAt: acknowledgedAt,
        testPushAcknowledgedAt: acknowledgedAt,
        userAgent: 'Mudaala opening-hours browser fixture',
      },
    });

    const reloadAcknowledgedProfilePromise = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/api/profile' && response.request().method() === 'GET';
    }, { timeout });
    await page.reload({ waitUntil: 'domcontentloaded', timeout });
    const reloadAcknowledgedProfile = await reloadAcknowledgedProfilePromise;
    if (!reloadAcknowledgedProfile.ok()) throw new Error('Reloading acknowledged shop profile failed: HTTP ' + reloadAcknowledgedProfile.status());

    // Once an alert-enabled device is acknowledged, the incomplete-shop prompt
    // is dismissible. Close it before editing shop hours.
    const acknowledgedSetupDialog = page.getByRole('dialog').filter({ hasText: /Welcome to Mudaala/i });
    if (await acknowledgedSetupDialog.isVisible().catch(() => false)) {
      await acknowledgedSetupDialog.getByRole('button', { name: 'Later', exact: true }).click();
      await acknowledgedSetupDialog.waitFor({ state: 'hidden', timeout });
    }

    // The button label depends on whether this profile already has a saved
    // schedule. Target the stable control relationship, not the initial label.
    const scheduleToggle = page.locator('button[aria-controls="bp-weekly-schedule"]');
    await scheduleToggle.waitFor({ state: 'visible', timeout });
    await scheduleToggle.click();
    const builder = page.getByRole('group', { name: 'Weekly opening schedule' });
    await builder.waitFor({ state: 'visible', timeout });
    await builder.getByRole('button', { name: 'Daily', exact: true }).click();
    await page.locator('#bp-open-time').fill('08:30');
    await page.locator('#bp-close-time').fill('18:00');
    await builder.getByRole('button', { name: 'Use this schedule' }).click();
    await page.getByText('Current hours: Daily, 8:30 am - 6:00 pm', { exact: true }).waitFor({ state: 'visible', timeout });

    // Applying a schedule collapses the builder; reopen it to test a custom day selection.
    await page.getByRole('button', { name: 'Edit weekly schedule', exact: true }).click();
    await builder.waitFor({ state: 'visible', timeout });

    // Verify individual days remain selectable on a narrow phone viewport.
    await builder.getByRole('button', { name: 'Clear days', exact: true }).click();
    await builder.getByRole('checkbox', { name: 'Monday' }).check();
    await builder.getByRole('checkbox', { name: 'Wednesday' }).check();
    await builder.getByRole('button', { name: 'Use this schedule' }).click();
    await page.getByText('Current hours: ' + expectedHours, { exact: true }).waitFor({ state: 'visible', timeout });

    const mobileSize = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      page: document.documentElement.scrollWidth,
    }));
    if (mobileSize.page > mobileSize.viewport + 1) {
      throw new Error('Opening-hours schedule introduced mobile horizontal overflow: ' + JSON.stringify(mobileSize));
    }

    const saveResponsePromise = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/api/profile' && response.request().method() === 'PUT';
    }, { timeout });
    await page.getByRole('button', { name: 'Save shop', exact: true }).click();
    const saveResponse = await saveResponsePromise;
    if (!saveResponse.ok()) throw new Error('Saving opening-hours schedule failed: HTTP ' + saveResponse.status());

    const reloadProfilePromise = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/api/profile' && response.request().method() === 'GET';
    }, { timeout });
    await page.reload({ waitUntil: 'domcontentloaded', timeout });
    const reloadProfile = await reloadProfilePromise;
    if (!reloadProfile.ok()) throw new Error('Reloading opening-hours profile failed: HTTP ' + reloadProfile.status());

    const postSaveDialog = page.getByRole('dialog').filter({ hasText: /Welcome to Mudaala/i });
    if (await postSaveDialog.isVisible().catch(() => false)) {
      if (!(await postSaveDialog.getByRole('button', { name: 'Later', exact: true }).count())) {
        throw new Error('Mandatory shop notifications gate returned despite an acknowledged test device');
      }
      await postSaveDialog.getByRole('button', { name: 'Later', exact: true }).click();
      await postSaveDialog.waitFor({ state: 'hidden', timeout });
    }

    await page.getByText('Current hours: ' + expectedHours, { exact: true }).waitFor({ state: 'visible', timeout });
    // The weekly builder stays collapsed after a fresh load; reopen it before
    // asserting the persisted individual-day selections.
    await page.getByRole('button', { name: 'Edit weekly schedule', exact: true }).click();
    await builder.waitFor({ state: 'visible', timeout });
    await page.waitForFunction(() => {
      const monday = document.querySelector('input[aria-label="Monday"]')
      const wednesday = document.querySelector('input[aria-label="Wednesday"]')
      return monday instanceof HTMLInputElement && monday.checked &&
        wednesday instanceof HTMLInputElement && wednesday.checked
    }, null, { timeout });

    console.log(JSON.stringify({
      openingHours: 'pass (Daily preset and individual days)',
      persistence: 'pass (saved and restored after a fresh page load)',
      mobile: 'pass (390px viewport, no horizontal overflow)',
    }, null, 2));
  } finally {
    await context.close()
    await fixtureDb.$disconnect()
  }
}

async function verifyMobileCart(browser) {
  // Exercise the real mobile layout at a narrow CSS viewport with touch input.
  // Chromium's isMobile device emulation in CI produced a mismatched layout
  // viewport for fixed controls, despite a correctly sized visual viewport.
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    hasTouch: true,
  });
  const page = await context.newPage();

  try {
    const offersResponse = await fetch(base + '/api/listings?type=OFFER&page=1&pageSize=10', {
      headers: { accept: 'application/json' },
    });
    if (!offersResponse.ok) throw new Error('Could not load public offers for mobile cart verification: HTTP ' + offersResponse.status);
    const payload = await offersResponse.json();
    const offer = Array.isArray(payload.items) ? payload.items.find(item => item.type === 'OFFER') : null;
    if (!offer) throw new Error('No active offer is available for mobile cart verification');

    await page.goto(base + '/#/listing/' + encodeURIComponent(offer.id), {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.getByRole('button', { name: /add to cart/i }).click();
    const cartBar = page.locator('button[aria-controls="cart-mobile-sheet"]');
    await cartBar.waitFor({ state: 'visible', timeout });
    try {
      await cartBar.click({ timeout });
    } catch (error) {
      const diagnostic = await page.evaluate(() => {
        const el = document.querySelector('button[aria-controls="cart-mobile-sheet"]');
        if (!(el instanceof HTMLElement)) return { found: false };
        const rect = el.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        const hit = document.elementFromPoint(x, y);
        const describe = (node) => {
          if (!(node instanceof HTMLElement)) return null;
          const style = getComputedStyle(node);
          const box = node.getBoundingClientRect();
          return {
            tag: node.tagName,
            text: (node.innerText || '').trim().slice(0, 100),
            className: typeof node.className === 'string' ? node.className.slice(0, 220) : '',
            position: style.position,
            zIndex: style.zIndex,
            transform: style.transform,
            opacity: style.opacity,
            pointerEvents: style.pointerEvents,
            rect: { x: box.x, y: box.y, width: box.width, height: box.height },
          };
        };
        const ancestors = (node) => {          const result = [];
          let current = node;
          while (current instanceof HTMLElement && result.length < 8) {
            result.push(describe(current));
            current = current.parentElement;
          }
          return result;
        };
        const metaViewport = document.querySelector('meta[name="viewport"]');
        return {
          viewport: { width: innerWidth, height: innerHeight },
          visualViewport: window.visualViewport ? {
            width: window.visualViewport.width,
            height: window.visualViewport.height,
            scale: window.visualViewport.scale,
          } : null,
          screen: { width: screen.width, height: screen.height, devicePixelRatio },
          viewportMeta: metaViewport?.getAttribute('content') ?? null,
          viewportMetas: Array.from(document.querySelectorAll('meta[name="viewport"]')).map(m => m.getAttribute('content')),
          rootZoom: getComputedStyle(document.documentElement).zoom,
          bodyZoom: getComputedStyle(document.body).zoom,
          outerSize: { width: outerWidth, height: outerHeight },
          rootBox: describe(document.documentElement),
          bodyBox: describe(document.body),
          documentSizes: {
            rootClient: { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight },
            rootScroll: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
            bodyScrollWidth: document.body.scrollWidth,
          },
          button: describe(el),
          buttonAncestors: ancestors(el),
          hitTarget: describe(hit),
          hitAncestors: ancestors(hit),
        };
      });
      console.error('Mobile cart click diagnostic:', JSON.stringify(diagnostic, null, 2));
      throw error;
    }
    const cartSheet = page.locator('#cart-mobile-sheet');
    await cartSheet.waitFor({ state: 'visible', timeout });
    await cartSheet.getByRole('button', { name: /close the cart/i }).click();
    await cartSheet.waitFor({ state: 'hidden', timeout });

    const post = page.getByRole('navigation', { name: 'Marketplace navigation' }).getByRole('button', { name: 'Post' });
    await post.waitFor({ state: 'visible', timeout });
    await post.click({ timeout });
    await page.waitForFunction(() => window.location.hash === '#/publish', null, { timeout });
    await page.getByRole('heading', { name: /sign in to post an ad/i }).waitFor({ state: 'visible', timeout });

    console.log(JSON.stringify({
      mobileCart: 'pass',
      cart: 'opened and closed by real clicks',
      post: 'reachable after cart dismissal',
      signedOutGuard: 'publish sign-in requirement shown',
    }, null, 2));
  } finally {
    await context.close();
  }
}

async function verifyBusinessInsights(browser) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    hasTouch: true,
  });
  const page = await context.newPage();
  const phone = uniquePhone();

  try {
    const registration = await context.request.post(base + '/api/auth/register', {
      data: {
        phone,
        name: 'Browser Business Insights Tester',
        password: 'password321',
        country: 'UG',
        acceptTerms: true,
      },
      headers: { origin: base, referer: base + '/' },
      timeout,
    });
    if (registration.status() !== 201) {
      throw new Error('Could not create disposable business-insights account: HTTP ' + registration.status() + ' ' + (await registration.text()).slice(0, 200));
    }

    const sessionResponsePromise = page.waitForResponse((response) => {
      return new URL(response.url()).pathname === '/api/auth/me' && response.request().method() === 'GET';
    }, { timeout });
    const profileResponsePromise = page.waitForResponse((response) => {
      return new URL(response.url()).pathname === '/api/profile' && response.request().method() === 'GET';
    }, { timeout });
    await page.goto(base + '/#/business', { waitUntil: 'domcontentloaded', timeout: 60000 });

    const sessionResponse = await sessionResponsePromise;
    if (!sessionResponse.ok()) throw new Error('Business-insights session request failed: HTTP ' + sessionResponse.status());
    const profileResponse = await profileResponsePromise;
    if (!profileResponse.ok()) throw new Error('Business-insights profile request failed: HTTP ' + profileResponse.status());
    // New seller accounts may open the first-run setup modal; dismiss it before
    // role-based queries, because the modal hides the background from the a11y tree.
    await page.waitForTimeout(100);
    const shopSetupDialog = page.getByRole('dialog').filter({ hasText: /Welcome to Mudaala/i });
    if (await shopSetupDialog.isVisible().catch(() => false)) {
      await shopSetupDialog.getByRole('button', { name: 'Later', exact: true }).click();
      await shopSetupDialog.waitFor({ state: 'hidden', timeout });
    }

    // The business dashboard starts with its Business insights disclosure closed.
    // Use the current accessible button name rather than the retired "More business tools" label.
    const insightsDisclosure = page.getByRole('button', { name: /Business insights/ });
    await insightsDisclosure.waitFor({ state: 'visible', timeout });
    // Subscribe before expanding so a fast cached/network response cannot be missed.
    const initialAnalyticsPromise = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/api/my/business-analytics' && url.searchParams.get('period') === '30d';
    }, { timeout });
    if (await insightsDisclosure.getAttribute('aria-expanded') !== 'true') {
      await insightsDisclosure.click();
    }
    const initialAnalytics = await initialAnalyticsPromise;
    if (!initialAnalytics.ok()) throw new Error('Initial business-analytics request failed: HTTP ' + initialAnalytics.status());
    await page.getByText('Product views', { exact: true }).waitFor({ state: 'visible', timeout });
    await page.getByRole('heading', { name: /Recorded sales/i }).waitFor({ state: 'visible', timeout });

    const sevenDayAnalyticsPromise = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/api/my/business-analytics' && url.searchParams.get('period') === '7d';
    }, { timeout });
    await page.getByRole('button', { name: '7 days', exact: true }).click();
    const sevenDayAnalytics = await sevenDayAnalyticsPromise;
    if (!sevenDayAnalytics.ok()) throw new Error('7-day business-analytics request failed: HTTP ' + sevenDayAnalytics.status());
    const payload = await sevenDayAnalytics.json();
    if (payload.period !== '7d') throw new Error('Business-insights period switch returned an unexpected period');

    // Follow the actual mobile workspace navigation into Sales & stock.
    // All records below belong to this disposable CI account and isolated database.
    await page.getByRole('button', { name: 'Open business navigation', exact: true }).click();
    const businessNavigation = page.getByRole('dialog');
    await businessNavigation.getByRole('button', { name: 'Sales & stock', exact: true }).click();
    await page.getByRole('heading', { name: 'Sales & stock', exact: true }).waitFor({ state: 'visible', timeout });

    // Create stock items through the same form the merchant uses. This is a
    // disposable CI account/database; no production records are involved.
    const oneName = 'Browser beans ' + Date.now();
    await page.locator('#business-product-name').fill(oneName);
    await page.locator('#business-product-unit').fill('kg');
    await page.locator('#business-product-price').fill('5000');
    await page.getByRole('button', { name: 'Add SKU, cost or starting stock', exact: true }).click();
    await page.locator('#business-stock-details').waitFor({ state: 'visible', timeout });
    await page.locator('#business-product-cost').fill('3000');
    await page.locator('#business-product-opening').fill('2');
    await page.locator('#business-product-reorder').fill('1');
    const productOneResponsePromise = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/my/business-products' && response.request().method() === 'POST', { timeout });
    await page.getByRole('button', { name: 'Save stock item', exact: true }).click();
    const productOneResponse = await productOneResponsePromise;
    if (productOneResponse.status() !== 201) throw new Error('First stock item UI failed: HTTP ' + productOneResponse.status());
    const one = await productOneResponse.json();
    await page.locator('select[id^="business-sale-product-"] option[value="' + one.product.id + '"]').first().waitFor({ state: 'attached', timeout });

    const twoName = 'Browser rice ' + Date.now();
    await page.locator('#business-product-name').fill(twoName);
    await page.locator('#business-product-unit').fill('kg');
    await page.locator('#business-product-price').fill('4500');
    await page.getByRole('button', { name: 'Add SKU, cost or starting stock', exact: true }).click();
    await page.locator('#business-stock-details').waitFor({ state: 'visible', timeout });
    await page.locator('#business-product-cost').fill('2800');
    await page.locator('#business-product-opening').fill('6');
    await page.locator('#business-product-reorder').fill('1');
    const productTwoResponsePromise = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/my/business-products' && response.request().method() === 'POST', { timeout });
    await page.getByRole('button', { name: 'Save stock item', exact: true }).click();
    const productTwoResponse = await productTwoResponsePromise;
    if (productTwoResponse.status() !== 201) throw new Error('Second stock item UI failed: HTTP ' + productTwoResponse.status());
    const two = await productTwoResponse.json();
    await page.locator('select[id^="business-sale-product-"] option[value="' + two.product.id + '"]').first().waitFor({ state: 'attached', timeout });

    await page.getByRole('button', { name: /Add another item/i }).click();
    const productSelects = page.locator('select[id^="business-sale-product-"]');
    if (await productSelects.count() !== 2) throw new Error('Multi-line sale did not render exactly two item selectors');
    await productSelects.nth(0).selectOption(one.product.id);
    await productSelects.nth(1).selectOption(two.product.id);
    const multiSaleResponsePromise = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/api/my/sales' && response.request().method() === 'POST';
    }, { timeout });
    await page.getByRole('button', { name: 'Record completed sale', exact: true }).click();
    const multiSaleResponse = await multiSaleResponsePromise;
    if (multiSaleResponse.status() !== 201) {
      throw new Error('Multi-item sale UI failed: HTTP ' + multiSaleResponse.status() + ' ' + (await multiSaleResponse.text()).slice(0, 300));
    }
    const multiSaleBody = await multiSaleResponse.json();
    if (multiSaleBody.sale?.items?.length !== 2) {
      throw new Error('The UI submitted a sale without both selected products');
    }
    await page.getByText('Low stock needs attention', { exact: true }).waitFor({ state: 'visible', timeout });

    // Return one sealed item against the original sale. The API caps cumulative
    // linked returns at the quantity actually sold for that stock item.
    await page.getByRole('button', { name: /Adjust stock/i }).first().click();
    await page.locator('#business-restock-product').selectOption(one.product.id);
    await page.getByLabel('What happened?').selectOption('RETURN');
    const originalSaleOption = page.locator('#business-stock-return-sale option[value="' + multiSaleBody.sale.id + '"]');
    await originalSaleOption.waitFor({ state: 'attached', timeout });
    await page.locator('#business-stock-return-sale').selectOption(multiSaleBody.sale.id);
    await page.getByLabel('Quantity (kg)', { exact: true }).fill('1');
    await page.getByLabel('Reason (required)').fill('Customer returned sealed goods');
    const returnResponsePromise = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/my/business-products/' + one.product.id + '/stock' && response.request().method() === 'POST', { timeout });
    await page.getByRole('button', { name: 'Save stock movement', exact: true }).click();
    const returnResponse = await returnResponsePromise;
    if (returnResponse.status() !== 201) throw new Error('Linked stock return UI failed: HTTP ' + returnResponse.status());
    await page.getByText('Low stock needs attention', { exact: true }).waitFor({ state: 'hidden', timeout });

    // Voiding the sale must not add the returned unit a second time.
    await page.getByRole('button', { name: 'Void', exact: true }).first().click();
    await page.locator('input[id^="void-sale-reason-"]').fill('Browser acceptance: void after a customer return');
    const voidResponsePromise = page.waitForResponse((response) => {
      const pathname = new URL(response.url()).pathname;
      return pathname.startsWith('/api/my/sales/') && pathname.endsWith('/void') && response.request().method() === 'POST';
    }, { timeout });
    await page.getByRole('button', { name: 'Confirm void', exact: true }).click();
    const voidResponse = await voidResponsePromise;
    if (!voidResponse.ok()) throw new Error('Sale void UI did not save: HTTP ' + voidResponse.status());

    // Stock can become low again after a later sale; the warning re-arms.
    const rearmProductSelect = page.locator('select[id^="business-sale-product-"]').first();
    await rearmProductSelect.selectOption(one.product.id);
    await page.locator('input[id^="business-sale-quantity-"]').first().fill('2');
    const rearmSalePromise = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/my/sales' && response.request().method() === 'POST', { timeout });
    await page.getByRole('button', { name: 'Record completed sale', exact: true }).click();
    const rearmSale = await rearmSalePromise;
    if (rearmSale.status() !== 201) throw new Error('Second sale for low-stock rearm test failed: HTTP ' + rearmSale.status());
    await page.getByText('Low stock needs attention', { exact: true }).waitFor({ state: 'visible', timeout });

    const viewport = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    if (viewport.scrollWidth > viewport.width + 1) {
      throw new Error('Business insights overflows mobile viewport: ' + JSON.stringify(viewport));
    }

    console.log(JSON.stringify({
      businessInsights: 'pass (authenticated My Business dashboard)',
      merchantOperations: 'pass (stock creation, multi-item sale, sale-linked return, void-after-return and low-stock re-arm on the phone layout)',
      analytics: 'pass (30-day load and 7-day period switch)',
      mobile: 'pass (390px viewport, no horizontal overflow)',
    }, null, 2));
  } finally {
    await context.close();
  }
}


async function verifyProductCollections(browser) {
  const [{ PrismaClient }, { PrismaPg }] = await Promise.all([
    import('@prisma/client'),
    import('@prisma/adapter-pg'),
  ])
  if (!process.env.DATABASE_URL) throw new Error('Product-collections browser fixture requires the disposable CI DATABASE_URL')
  const fixtureDb = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 3 }),
  })
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
  const page = await context.newPage();
  const phone = uniquePhone();
  let accountCreated = false;
  try {
    const registration = await context.request.post(base + '/api/auth/register', {
      data: { phone, name: 'Browser Collections Tester', password: 'password321', country: 'UG', acceptTerms: true },
      headers: { origin: base, referer: base + '/' }, timeout,
    });
    if (registration.status() !== 201) throw new Error('Could not create collection-test account: HTTP ' + registration.status() + ' ' + (await registration.text()).slice(0, 200));
    accountCreated = true;
    await syncSessionCookie(context, registration);
    const registered = await registration.json();
    const userId = registered.user?.id;
    if (!userId) throw new Error('Registration response did not include the test account id');

    // The follow endpoint is intentionally shop-scoped and only exists once
    // the seller has created a real BusinessProfile. Create that profile here
    // so this journey verifies the actual owner state, not a profile-less user.
    const profileResponse = await context.request.put(base + '/api/profile', {
      data: {
        businessName: 'Browser Collection Shop ' + Date.now(),
        photoUrl: null,
        category: null,
        description: 'Disposable browser-test shop profile.',
        county: 'Kampala',
        area: 'Test Area',
        phone,
        whatsapp: null,
        hours: null,
      },
      headers: { origin: base, referer: base + '/' },
      timeout,
    });
    if (profileResponse.status() !== 200) {
      throw new Error('Could not create collection-test shop profile: HTTP ' + profileResponse.status() + ' ' + (await profileResponse.text()).slice(0, 300));
    }

    const listingTitle = 'Browser collection item ' + Date.now();
    const listingResponse = await context.request.post(base + '/api/listings', {
      data: { type: 'OFFER', title: listingTitle, description: 'A real test offer for the collection UI.', category: 'scrap-recyclables', price: 500, currency: 'UGX', priceNegotiable: false, unit: 'piece', quantity: 3, country: 'UG', county: 'Kampala', area: 'Test Area', contactPhone: phone, contactWhatsapp: null },
      headers: { origin: base, referer: base + '/' }, timeout,
    });
    if (listingResponse.status() !== 201) throw new Error('Could not create collection-test listing: HTTP ' + listingResponse.status() + ' ' + (await listingResponse.text()).slice(0, 300));

    const sessionResponsePromise = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/auth/me' && response.request().method() === 'GET', { timeout });
    const listingsResponsePromise = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/my/listings' && response.request().method() === 'GET', { timeout });
    const profileResponsePromise = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/profile' && response.request().method() === 'GET', { timeout });
    await page.goto(base + '/#/business', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const [sessionResponse, listingsResponse, profileFetchResponse] = await Promise.all([sessionResponsePromise, listingsResponsePromise, profileResponsePromise]);
    if (!sessionResponse.ok()) throw new Error('Collection UI session request failed: HTTP ' + sessionResponse.status());
    if (!listingsResponse.ok()) throw new Error('Collection UI listing request failed: HTTP ' + listingsResponse.status());
    if (!profileFetchResponse.ok()) throw new Error('Collection UI profile request failed: HTTP ' + profileFetchResponse.status());
    const sessionPayload = await sessionResponse.json();
    if (sessionPayload.user?.id !== userId) throw new Error('Collection UI browser session did not resolve to the registered seller');

    // Creating a retail profile activates the mandatory notification gate.
    // Prove it cannot be dismissed before seeding a verified device state in
    // the disposable CI database, then reload to exercise the collection UI.
    const shopSetupDialog = page.getByRole('dialog').filter({ hasText: /Welcome to Mudaala/i });
    await shopSetupDialog.waitFor({ state: 'visible', timeout })
    await shopSetupDialog.getByText(/Notification setup is required to complete your shop/i).waitFor({ state: 'visible', timeout })
    if (await shopSetupDialog.getByRole('button', { name: 'Later', exact: true }).count()) {
      throw new Error('Retail shop notification gate unexpectedly exposes a Later escape in collection journey')
    }
    await page.keyboard.press('Escape')
    await shopSetupDialog.waitFor({ state: 'visible', timeout })

    const acknowledgedAt = new Date()
    await fixtureDb.pushSubscription.create({
      data: {
        userId,
        endpoint: 'https://push-fixture.invalid/product-collections-' + Date.now() + '-' + Math.random().toString(36).slice(2),
        p256dh: 'A'.repeat(87),
        auth: 'B'.repeat(22),
        testPushAcceptedAt: acknowledgedAt,
        testPushAcknowledgedAt: acknowledgedAt,
        userAgent: 'Mudaala product-collections browser fixture',
      },
    })

    const reloaded = page.waitForResponse((response) => {
      const url = new URL(response.url())
      return url.pathname === '/api/profile' && response.request().method() === 'GET'
    }, { timeout })
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 })
    const profileReload = await reloaded
    if (!profileReload.ok()) throw new Error('Collection profile reload failed: HTTP ' + profileReload.status())
    if (await shopSetupDialog.isVisible().catch(() => false)) {
      await shopSetupDialog.getByRole('button', { name: 'Later', exact: true }).click()
      await shopSetupDialog.waitFor({ state: 'hidden', timeout })
    }
    // Wait for the actual dashboard, not only its data requests. React can
    // resolve the profile/listing fetches before the post-navigation view and
    // responsive navigation finish committing to the DOM.
    await page.getByRole('heading', { name: 'My business', exact: true }).waitFor({ state: 'visible', timeout });

    // Merchant navigation stays direct: four frequent actions remain in
    // the bottom bar, while the header drawer exposes every other destination.
    const bottomNavigation = page.getByRole('navigation', { name: 'Business workspace navigation' });
    try {
      await bottomNavigation.waitFor({ state: 'visible', timeout });
    } catch (error) {
      const navigationDiagnostic = await page.evaluate(() => ({
        viewport: { width: window.innerWidth, height: window.innerHeight },
        path: window.location.href,
        headings: Array.from(document.querySelectorAll('h1,h2,h3')).map((element) => (element.textContent || '').trim()).filter(Boolean).slice(0, 20),
        navigations: Array.from(document.querySelectorAll('nav')).map((element) => {
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return {
            label: element.getAttribute('aria-label'),
            hidden: element.getAttribute('aria-hidden'),
            display: style.display,
            visibility: style.visibility,
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            text: (element.innerText || '').trim().slice(0, 300),
          };
        }),
        dialogs: Array.from(document.querySelectorAll('[role="dialog"]')).map((element) => ({
          hidden: element.getAttribute('aria-hidden'),
          text: (element.textContent || '').trim().slice(0, 180),
        })),
      }));
      throw new Error('Business workspace bottom navigation did not become visible: ' + JSON.stringify(navigationDiagnostic) + '; original: ' + String(error));
    }
    const bottomActions = await bottomNavigation.getByRole('button').count();
    if (bottomActions !== 4) throw new Error('Merchant mobile bottom navigation should have exactly four actions; found ' + bottomActions);
    const alertsButton = page.getByRole('button', { name: /Alerts/ });
    await alertsButton.waitFor({ state: 'visible', timeout });
    await alertsButton.click();
    await bottomNavigation.waitFor({ state: 'visible', timeout });
    await bottomNavigation.getByRole('button', { name: 'Overview', exact: true }).click();
    const drawerTrigger = page.getByRole('button', { name: 'Open business navigation' });
    await drawerTrigger.waitFor({ state: 'visible', timeout });    await drawerTrigger.click();
    const navigationDrawer = page.getByRole('dialog', { name: 'Business navigation' });
    await navigationDrawer.waitFor({ state: 'visible', timeout });
    for (const destination of ['Sales & stock', 'Sell Wholesale', 'MVP programme']) {
      await navigationDrawer.getByRole('button', { name: destination, exact: true }).waitFor({ state: 'visible', timeout });
    }
    // Profile and Settings live in the account menu; the mobile business
    // drawer exposes the public shop and support links in its footer.
    await navigationDrawer.getByRole('button', { name: 'View public shop', exact: true }).waitFor({ state: 'visible', timeout });
    await navigationDrawer.getByRole('link', { name: 'Need help with your shop?', exact: true }).waitFor({ state: 'visible', timeout });
    if (await navigationDrawer.getByRole('button', { name: 'More', exact: true }).count()) {
      throw new Error('Merchant navigation must not contain a More destination');
    }
    // Products is one of the four persistent workspace bottom-bar actions;
    // the drawer intentionally contains only the secondary destinations.
    await page.keyboard.press('Escape');
    await navigationDrawer.waitFor({ state: 'hidden', timeout });
    await bottomNavigation.getByRole('button', { name: 'Products', exact: true }).click();
    const collectionsDisclosure = page.locator('summary').filter({ hasText: 'Organise products into collections' });
    await collectionsDisclosure.waitFor({ state: 'visible', timeout });
    await collectionsDisclosure.click();
    try {
      await page.getByRole('heading', { name: 'Product collections', exact: true }).waitFor({ state: 'visible', timeout });
    } catch (error) {
      const diagnostic = await page.evaluate(() => ({
        url: window.location.href,
        headings: Array.from(document.querySelectorAll('h1,h2,h3')).map((element) => (element.textContent || '').trim()).filter(Boolean).slice(0, 30),
        bodyText: document.body.innerText.slice(0, 2500),
        dialogs: Array.from(document.querySelectorAll('[role="dialog"]')).map((element) => (element.textContent || '').trim().slice(0, 250)),
      }));
      throw new Error('Products collection manager did not render: ' + JSON.stringify(diagnostic) + '; original: ' + String(error));
    }

    const collectionTitle = 'Browser collection ' + Date.now();
    await page.getByPlaceholder('e.g. Freshly baked today').fill(collectionTitle);
    await page.getByPlaceholder('Tell buyers what belongs in this collection.').fill('A curated collection for the browser regression test.');
    const createResponsePromise = page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/my/collections', { timeout });
    await page.getByRole('button', { name: 'Create collection', exact: true }).click();
    const createResponse = await createResponsePromise;
    if (createResponse.status() !== 201) throw new Error('Collection creation failed: HTTP ' + createResponse.status() + ' ' + (await createResponse.text()).slice(0, 300));
    await page.getByText('Collection created.', { exact: true }).waitFor({ state: 'visible', timeout });

    const collectionTitleCard = page.locator('[data-slot="card-title"]').filter({ hasText: collectionTitle });
    await collectionTitleCard.waitFor({ state: 'visible', timeout });
    const addForm = page.locator('form').filter({ has: page.getByLabel('Choose a product for ' + collectionTitle) });
    await addForm.getByLabel('Choose a product for ' + collectionTitle).selectOption({ label: listingTitle });
    const addResponsePromise = page.waitForResponse((response) => response.request().method() === 'POST' && new URL(response.url()).pathname.endsWith('/items') && new URL(response.url()).pathname.includes('/api/my/collections/'), { timeout });
    await addForm.getByRole('button', { name: /Add product/i }).click();
    const addResponse = await addResponsePromise;
    if (addResponse.status() !== 201) throw new Error('Adding a product to the collection failed: HTTP ' + addResponse.status() + ' ' + (await addResponse.text()).slice(0, 300));
    // The listing title also exists in the add-product <select> option; assert
    // the persisted item in the rendered collection list to avoid a strict-mode
    // collision between the option and the actual collection item.
    const collectionCard = page.locator('[data-slot="card"]').filter({ hasText: collectionTitle });
    await collectionCard.locator('ul.divide-y.rounded-md.border').getByText(listingTitle, { exact: true }).waitFor({ state: 'visible', timeout });

    const shopResponsePromise = page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/api/shops/' + encodeURIComponent(userId), { timeout });
    const followResponsePromise = page.waitForResponse((response) =>
      new URL(response.url()).pathname === '/api/shops/' + encodeURIComponent(userId) + '/follow', { timeout });
    await page.goto(base + '/#/shop/' + userId, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const [shopResponse, followResponse] = await Promise.all([shopResponsePromise, followResponsePromise]);
    if (!shopResponse.ok()) throw new Error('Owner shop data failed to load: HTTP ' + shopResponse.status());
    if (!followResponse.ok()) throw new Error('Owner follow state failed to load: HTTP ' + followResponse.status());
    await page.getByText('Your shop', { exact: true }).waitFor({ state: 'visible', timeout });

    // The in-app shop catalogue must expose its own search bar and search the
    // complete catalogue, not only the current 24-item page.
    const inAppShopSearch = page.getByLabel('Search this shop');
    await inAppShopSearch.waitFor({ state: 'visible', timeout });
    const matchingShopSearch = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/api/shops/' + encodeURIComponent(userId) &&
        url.searchParams.get('q') === listingTitle;
    }, { timeout });
    await inAppShopSearch.fill(listingTitle);
    const matchingSearchResponse = await matchingShopSearch;
    if (!matchingSearchResponse.ok()) throw new Error('In-app shop search failed: HTTP ' + matchingSearchResponse.status());
    const matchingSearchPayload = await matchingSearchResponse.json();
    if (matchingSearchPayload?.listingPagination?.total !== 1 ||
        matchingSearchPayload?.listings?.[0]?.title !== listingTitle) {
      throw new Error('In-app shop search did not return its exact shop product: ' + JSON.stringify({
        total: matchingSearchPayload?.listingPagination?.total,
        titles: matchingSearchPayload?.listings?.map((item) => item.title),
      }));
    }
    await page.getByText(listingTitle, { exact: true }).waitFor({ state: 'visible', timeout });

    const noMatchShopSearch = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/api/shops/' + encodeURIComponent(userId) &&
        url.searchParams.get('q') === 'no matching shop product';
    }, { timeout });
    await inAppShopSearch.fill('no matching shop product');
    const noMatchSearchResponse = await noMatchShopSearch;
    if (!noMatchSearchResponse.ok()) throw new Error('In-app shop no-match search failed: HTTP ' + noMatchSearchResponse.status());
    const noMatchPayload = await noMatchSearchResponse.json();
    if (noMatchPayload?.listingPagination?.total !== 0) {
      throw new Error('In-app shop search should return zero for a missing product');
    }
    await page.getByText('No exact match in this shop.', { exact: true }).waitFor({ state: 'visible', timeout });
    await inAppShopSearch.fill('');

    const publicCollection = page.getByRole('region', { name: 'Shop product collections' }).getByRole('button', { name: new RegExp(collectionTitle) });
    await publicCollection.waitFor({ state: 'visible', timeout });
    await publicCollection.click();
    const collectionRegion = page.getByRole('region', { name: 'Shop product collections' });
    await collectionRegion.getByText(listingTitle, { exact: true }).waitFor({ state: 'visible', timeout });

    // The owner-facing shop and follow bar must fit on the narrowest phones,
    // tablets and desktop widths. Check both page bounds and clipped controls:
    // a child can be cut off without increasing document.scrollWidth.
    const shopViewportWidths = [320, 360, 375, 390, 414, 430, 640, 768, 1024, 1280, 1536];
    for (const width of shopViewportWidths) {
      await page.setViewportSize({ width, height: 844 });
      const layout = await page.evaluate(() => {
        const viewportWidth = document.documentElement.clientWidth;
        const isVisible = (element) => {
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          return rect.width > 0 && rect.height > 0 &&
            style.display !== 'none' && style.visibility !== 'hidden' &&
            style.position !== 'fixed' && style.position !== 'absolute';
        };
        const inHorizontalScroller = (element) => {
          let parent = element.parentElement;
          while (parent && parent !== document.body && parent !== document.documentElement) {
            const style = getComputedStyle(parent);
            if (/(auto|scroll)/.test(style.overflowX) && parent.scrollWidth > parent.clientWidth + 1) return true;
            parent = parent.parentElement;
          }
          return false;
        };
        const offenders = Array.from(document.querySelectorAll('body *'))
          .filter(isVisible)
          .filter((element) => {
            if (inHorizontalScroller(element)) return false;
            const rect = element.getBoundingClientRect();
            const interactive = element.matches('button, a, input, select, textarea, [role="button"]');
            const clippedControl = interactive && element.scrollWidth > element.clientWidth + 1;
            return rect.left < -1 || rect.right > viewportWidth + 1 || clippedControl;
          })
          .slice(0, 25)
          .map((element) => {
            const rect = element.getBoundingClientRect();
            return {
              tag: element.tagName.toLowerCase(),
              text: (element.innerText || element.getAttribute('aria-label') || '').trim().slice(0, 80),
              left: Math.round(rect.left),
              right: Math.round(rect.right),
              width: element.clientWidth,
              scrollWidth: element.scrollWidth,
            };
          });
        const main = document.querySelector('main');
        return {
          viewportWidth,
          documentScrollWidth: document.documentElement.scrollWidth,
          mainWidth: main?.clientWidth ?? null,
          mainScrollWidth: main?.scrollWidth ?? null,
          hasOwnerShopLabel: Array.from(document.querySelectorAll('body *')).some((element) =>
            element.textContent?.trim() === 'Your shop' && isVisible(element)),
          offenders,
        };
      });
      if (layout.documentScrollWidth > width + 1 ||
          (layout.mainWidth !== null && layout.mainScrollWidth > layout.mainWidth + 1) ||
          layout.offenders.length > 0 ||
          !layout.hasOwnerShopLabel) {
        throw new Error('Owner shop layout failed at ' + width + 'px: ' + JSON.stringify(layout));
      }
    }

    console.log(JSON.stringify({
      productCollections: 'pass (create, add own active offer, public shop visibility)',
      ownerShopResponsive: 'pass (owner follow state and interactive controls fit at 11 widths from 320px to 1536px)',
    }, null, 2));
  } finally {
    if (accountCreated) {
      await context.request.delete(base + '/api/account', { data: { password: 'password321' }, headers: { origin: base, referer: base + '/' }, timeout }).catch(() => undefined);
    }
    await context.close();
    await fixtureDb.$disconnect();
  }
}


async function verifyWholesalePartnerships(browser) {
  const [{ PrismaClient }, { PrismaPg }] = await Promise.all([
    import('@prisma/client'),
    import('@prisma/adapter-pg'),
  ])
  if (!process.env.DATABASE_URL) throw new Error('Wholesale browser fixture requires the disposable CI DATABASE_URL')
  const fixtureDb = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 3 }),
  })
  const supplierContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
  const retailerContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
  const supplierPage = await supplierContext.newPage();
  const retailerPage = await retailerContext.newPage();
  const supplierFixture = reusableBrowserAccounts.supplier;
  const retailerFixture = reusableBrowserAccounts.retailer;
  if (!supplierFixture || !retailerFixture) {
    throw new Error('Supplier browser journey requires the disposable seller and retailer accounts created by earlier browser checks.');
  }
  const supplierPhone = supplierFixture.phone;
  const retailerPhone = retailerFixture.phone;
  let supplierCreated = false;
  let retailerCreated = false;
  const supplierName = 'Browser Supplier ' + Date.now();
  const retailerName = 'Browser Retailer ' + Date.now();
  const programmeTitle = 'Supplier partnership ' + Date.now();
  const listingTitle = 'Supplier test cooking oil ' + Date.now();
  const wholesalePrice = 48000;

  async function createProfile(context, businessName, phone) {
    const response = await context.request.put(base + '/api/profile', {
      data: {
        businessName,
        photoUrl: null,
        category: null,
        description: 'Disposable browser-test business profile.',
        county: 'Kampala',
        area: 'Nakawa',
        phone,
        whatsapp: null,        hours: null,
      },
      headers: { origin: base, referer: base + '/' },
      timeout,
    });
    if (!response.ok()) {
      throw new Error('Could not create browser-test business profile: HTTP ' + response.status() + ' ' + (await response.text()).slice(0, 300));
    }
  }

  try {
    // Reuse two disposable accounts created by earlier browser journeys. This
    // avoids inflating the normal registration rate limit in the same CI run.
    const supplierLogin = await supplierContext.request.post(base + '/api/auth/login', {
      data: { phone: supplierFixture.phone, password: supplierFixture.password },
      headers: { origin: base, referer: base + '/' },
      timeout,
    });
    if (supplierLogin.status() !== 200) {
      throw new Error('Could not sign in supplier browser fixture: HTTP ' + supplierLogin.status() + ' ' + (await supplierLogin.text()).slice(0, 300));
    }
    supplierCreated = true;
    await syncSessionCookie(supplierContext, supplierLogin);
    const supplierUser = (await supplierLogin.json()).user;
    if (!supplierUser?.id) throw new Error('Supplier fixture login did not return a user id');

    const retailerLogin = await retailerContext.request.post(base + '/api/auth/login', {
      data: { phone: retailerFixture.phone, password: retailerFixture.password },
      headers: { origin: base, referer: base + '/' },
      timeout,
    });
    if (retailerLogin.status() !== 200) {
      throw new Error('Could not sign in retailer browser fixture: HTTP ' + retailerLogin.status() + ' ' + (await retailerLogin.text()).slice(0, 300));
    }
    retailerCreated = true;
    await syncSessionCookie(retailerContext, retailerLogin);
    const retailerUser = (await retailerLogin.json()).user
    if (!retailerUser?.id) throw new Error('Retailer fixture login did not return a user id')

    await createProfile(supplierContext, supplierName, supplierPhone);
    await createProfile(retailerContext, retailerName, retailerPhone);
    const supplierProfileResponse = await supplierContext.request.get(base + '/api/profile', { timeout });
    if (!supplierProfileResponse.ok()) {
      throw new Error('Could not read supplier browser-test profile: HTTP ' + supplierProfileResponse.status());
    }
    const supplierProfile = (await supplierProfileResponse.json()).profile;
    if (supplierProfile?.businessName !== supplierName) {
      throw new Error('Supplier profile name did not persist. Expected "' + supplierName + '", received "' + (supplierProfile?.businessName ?? 'null') + '".');
    }

    // This supplier has no consumer listing or storefront. The product exists
    // only in the supplier catalogue and is shared with retailers through Partnerships.
    const catalogueResponse = await supplierContext.request.post(base + '/api/my/supplier-catalogue', {
      data: {
        title: listingTitle,
        description: 'A private supplier product sold by carton.',
        category: 'food',
        unit: 'carton of 12',
        isPublicPreview: true,
      },
      headers: { origin: base, referer: base + '/' },
      timeout,
    });
    if (catalogueResponse.status() !== 201) {
      throw new Error('Could not create supplier browser-test catalogue item: HTTP ' + catalogueResponse.status() + ' ' + (await catalogueResponse.text()).slice(0, 300));
    }
    const supplierProduct = (await catalogueResponse.json()).item;
    if (!supplierProduct?.id) throw new Error('Supplier catalogue item was not returned');
    const hiddenRetailShop = await supplierContext.request.get(base + '/api/shops/' + encodeURIComponent(supplierUser.id), { timeout });
    if (hiddenRetailShop.status() !== 404) {
      throw new Error('Supplier-only business unexpectedly exposed a consumer storefront after adding a private product: HTTP ' + hiddenRetailShop.status());
    }

    const programmeResponse = await supplierContext.request.put(base + '/api/my/wholesale-programme', {
      data: {
        title: programmeTitle,
        description: 'A disposable supplier programme used for browser acceptance.',
        serviceArea: 'Kampala',
        status: 'ACTIVE',
        openingOrderMinimum: 30000,
        reorderOrderMinimum: 15000,
        criteria: [{
          title: 'Operating retail business',
          description: 'Tell the supplier where your shop serves customers.',
          importance: 'REQUIRED',
          timing: 'APPLICATION',
          evidenceType: 'TEXT',
          sortOrder: 0,
        }],
        products: [{ listingId: supplierProduct.id, wholesalePrice, minimumQuantity: 1, packIncrement: 1, unit: 'carton of 12' }],
      },
      headers: { origin: base, referer: base + '/' },
      timeout,
    });
    if (!programmeResponse.ok()) {
      throw new Error('Could not create supplier browser-test programme: HTTP ' + programmeResponse.status() + ' ' + (await programmeResponse.text()).slice(0, 500));
    }
    const programme = (await programmeResponse.json()).programme;
    if (!programme?.id) throw new Error('Supplier programme was not returned');
    const directoryResponse = await retailerContext.request.get(base + '/api/wholesale-programmes', { timeout });
    if (!directoryResponse.ok()) {
      throw new Error('Supplier directory API failed: HTTP ' + directoryResponse.status());
    }
    const directorySupplier = (await directoryResponse.json()).programmes.find((item) => item.id === programme.id);
    if (!directorySupplier) throw new Error('Published supplier offer did not appear in the public supplier directory.');
    if (directorySupplier.supplier?.name !== supplierName) {
      throw new Error('Supplier directory returned the wrong business name. Expected "' + supplierName + '", received "' + (directorySupplier.supplier?.name ?? 'null') + '".');
    }

    // The supplier sees and manages the programme in the Sell Wholesale workspace.
    await supplierPage.goto(base + '/#/partnerships', { waitUntil: 'domcontentloaded', timeout: 60000 });
    // Supplier-only profiles must not be prompted to build a consumer shop.
    const supplierSetupDialog = supplierPage.getByRole('dialog').filter({ hasText: /Welcome to Mudaala/i });
    await supplierPage.getByRole('heading', { name: 'Sell Wholesale', exact: true }).waitFor({ state: 'visible', timeout });
    if (await supplierSetupDialog.isVisible().catch(() => false)) {
      throw new Error('Supplier-only account was shown the retail shop setup prompt');
    }
    await supplierPage.getByRole('heading', { name: 'Supply to retailers', exact: true }).waitFor({ state: 'visible', timeout });
    const supplierProgrammeTitle = await supplierPage.locator('#wholesale-title').inputValue();
    if (supplierProgrammeTitle !== programmeTitle) throw new Error('Supplier programme title did not load in the Sell Wholesale editor');

    // A retailer discovers the supplier's published offer and applies through the public UI.
    await retailerPage.goto(base + '/#/partnerships', { waitUntil: 'domcontentloaded', timeout: 60000 });
    const retailerSetupDialog = retailerPage.getByRole('dialog').filter({ hasText: /Welcome to Mudaala/i });
    await retailerSetupDialog.waitFor({ state: 'visible', timeout })
    await retailerSetupDialog.getByText(/Notification setup is required to complete your shop/i).waitFor({ state: 'visible', timeout })
    if (await retailerSetupDialog.getByRole('button', { name: 'Later', exact: true }).count()) {
      throw new Error('Retail seller notification gate unexpectedly exposes a Later escape in wholesale journey')
    }
    await retailerPage.keyboard.press('Escape')
    await retailerSetupDialog.waitFor({ state: 'visible', timeout })

    const acknowledgedAt = new Date()
    await fixtureDb.pushSubscription.create({
      data: {
        userId: retailerUser.id,
        endpoint: 'https://push-fixture.invalid/wholesale-retailer-' + Date.now() + '-' + Math.random().toString(36).slice(2),
        p256dh: 'A'.repeat(87),
        auth: 'B'.repeat(22),
        testPushAcceptedAt: acknowledgedAt,
        testPushAcknowledgedAt: acknowledgedAt,
        userAgent: 'Mudaala wholesale retailer browser fixture',
      },
    })
    const retailerProfileReload = retailerPage.waitForResponse((response) => {
      const url = new URL(response.url())
      return url.pathname === '/api/profile' && response.request().method() === 'GET'
    }, { timeout })
    await retailerPage.reload({ waitUntil: 'domcontentloaded', timeout: 60000 })
    const retailerReloadResponse = await retailerProfileReload
    if (!retailerReloadResponse.ok()) throw new Error('Wholesale retailer profile reload failed: HTTP ' + retailerReloadResponse.status())
    if (await retailerSetupDialog.isVisible().catch(() => false)) {
      await retailerSetupDialog.getByRole('button', { name: 'Later', exact: true }).click()
      await retailerSetupDialog.waitFor({ state: 'hidden', timeout })
    }
    await retailerPage.getByRole('heading', { name: 'Sell Wholesale', exact: true }).waitFor({ state: 'visible', timeout });
    await retailerPage.getByRole('button', { name: 'Find Suppliers', exact: true }).click();
    await retailerPage.getByRole('textbox', { name: 'Search suppliers by business, product or area' }).fill(listingTitle);
    const supplierCard = retailerPage.locator('article').filter({ hasText: programmeTitle });
    await supplierCard.waitFor({ state: 'visible', timeout });
    const visibleSupplierCardText = await supplierCard.innerText();
    if (!visibleSupplierCardText.includes(supplierName)) {
      throw new Error('Supplier card did not render the verified supplier name. Card text: ' + visibleSupplierCardText.slice(0, 500));
    }
    if ((await supplierCard.innerText()).includes(String(wholesalePrice))) {
      throw new Error('Public supplier discovery exposed the private wholesale price');
    }
    await supplierCard.getByRole('button', { name: 'View supplier', exact: true }).click();
    await retailerPage.getByRole('heading', { name: programmeTitle, exact: true }).waitFor({ state: 'visible', timeout });
    await retailerPage.locator('textarea[placeholder="Your answer"]').fill('We operate a neighbourhood shop in Nakawa, Kampala.');
    const applyResponsePromise = retailerPage.waitForResponse((response) =>
      response.request().method() === 'POST'
      && new URL(response.url()).pathname === '/api/wholesale-programmes/' + programme.id + '/applications',
    { timeout });
    await retailerPage.getByRole('button', { name: 'Submit retailer application', exact: true }).click();
    const applyResponse = await applyResponsePromise;
    if (applyResponse.status() !== 201) {
      throw new Error('Retailer browser application failed: HTTP ' + applyResponse.status() + ' ' + (await applyResponse.text()).slice(0, 300));
    }
    const applicationId = (await applyResponse.json()).application?.id;
    if (!applicationId) throw new Error('Retailer application response did not include an id');
    await retailerPage.getByText(/Your application has been submitted/i).waitFor({ state: 'visible', timeout });
    if (await retailerPage.getByText('48,000', { exact: false }).count()) {
      throw new Error('Private supplier price was visible before supplier approval');
    }

    // The supplier reviews the application in Partnerships and approves the offer.
    await supplierPage.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
    await supplierPage.getByRole('button', { name: /^Applications/ }).click();
    await supplierPage.getByRole('button', { name: new RegExp(retailerName) }).waitFor({ state: 'visible', timeout });
    await supplierPage.getByRole('button', { name: new RegExp(retailerName) }).click();
    const approveResponsePromise = supplierPage.waitForResponse((response) =>
      response.request().method() === 'PATCH'
      && new URL(response.url()).pathname.startsWith('/api/my/wholesale-applications/'),
    { timeout });
    await supplierPage.getByRole('button', { name: 'Approve all products', exact: true }).click();
    const approveResponse = await approveResponsePromise;
    if (!approveResponse.ok()) {
      throw new Error('Supplier browser approval failed: HTTP ' + approveResponse.status() + ' ' + (await approveResponse.text()).slice(0, 300));
    }

    // Confirm the retailer's private application API contains this supplier before
    // checking how the connection card renders in the browser.
    const retailerApplicationsResponse = await retailerContext.request.get(base + '/api/my/retailer-applications', { timeout });
    if (!retailerApplicationsResponse.ok()) {
      throw new Error('Retailer supplier-connections API failed: HTTP ' + retailerApplicationsResponse.status());
    }
    const retailerApplications = (await retailerApplicationsResponse.json()).applications ?? [];    const retailerApplication = retailerApplications.find((item) => item.id === applicationId);
    if (!retailerApplication) throw new Error('Retailer supplier-connections API did not return the submitted application.');
    if (retailerApplication.supplier?.name !== supplierName) {
      throw new Error('Retailer supplier-connections API returned the wrong supplier name. Expected "' + supplierName + '", received "' + (retailerApplication.supplier?.name ?? 'null') + '".');
    }

    // The retailer explicitly accepts the supplier's saved terms before private pricing is unlocked.
    await retailerPage.goto(base + '/#/partnerships', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await retailerPage.getByRole('button', { name: 'My supplier connections', exact: true }).click();
    const retailerConnectionCard = retailerPage.locator('article').filter({ hasText: programmeTitle });
    await retailerConnectionCard.waitFor({ state: 'visible', timeout });
    const retailerConnectionCardText = await retailerConnectionCard.innerText();
    if (!retailerConnectionCardText.includes(supplierName)) {
      throw new Error('Retailer connection card did not render the supplier name. Card text: ' + retailerConnectionCardText.slice(0, 600));
    }
    await retailerPage.getByText('48,000', { exact: false }).waitFor({ state: 'visible', timeout });
    await retailerPage.getByRole('checkbox').check();
    const acceptResponsePromise = retailerPage.waitForResponse((response) =>
      response.request().method() === 'POST'
      && new URL(response.url()).pathname === '/api/my/wholesale-partnerships/' + applicationId + '/accept',
    { timeout });
    const acceptButton = retailerPage.getByRole('button', { name: 'Accept supplier connection', exact: true });
    await acceptButton.waitFor({ state: 'visible', timeout });
    await acceptButton.click();
    const acceptResponse = await acceptResponsePromise;
    if (acceptResponse.status() !== 200) {
      throw new Error('Retailer browser acceptance failed: HTTP ' + acceptResponse.status() + ' ' + (await acceptResponse.text()).slice(0, 300));
    }
    // The UI reports successful acceptance and then renders the agreed wholesale price.
    await retailerPage.getByText(/You accepted the supplier's terms/i).waitFor({ state: 'visible', timeout });
    await retailerPage.getByText(new RegExp('48,000')).waitFor({ state: 'visible', timeout });

    const viewport = await retailerPage.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    if (viewport.scrollWidth > viewport.width + 1) {
      throw new Error('Supplier partnership UI overflows the 390px mobile viewport: ' + JSON.stringify(viewport));
    }

    console.log(JSON.stringify({
      supplierPartnershipBrowser: 'pass',
      supplier: 'supplier-only programme visible in Partnerships without a consumer shop',
      retailer: 'discovered supplier-only product, applied, reviewed offer and accepted carton terms',
      privacy: 'wholesale price hidden before approval and acceptance',
      mobile: '390px viewport, no horizontal overflow',
    }, null, 2));
  } finally {
    if (retailerCreated) {
      await retailerContext.request.delete(base + '/api/account', {
        data: { password: 'password321' }, headers: { origin: base, referer: base + '/' }, timeout,
      }).catch(() => undefined);
    }
    if (supplierCreated) {
      await supplierContext.request.delete(base + '/api/account', {
        data: { password: 'password321' }, headers: { origin: base, referer: base + '/' }, timeout,
      }).catch(() => undefined);
    }
    await retailerContext.close();
    await supplierContext.close();
    await fixtureDb.$disconnect();
  }
}

(async () => {
  const { chromium } = await import('/tmp/mudaala-browser-test/node_modules/playwright/index.mjs');
  const browser = await chromium.launch({ headless: true });
  try {
    await verifySavedSearch(browser);
    await verifyBuyerBoards(browser);
    await verifyAccountDropdown(browser);
    await verifyTelegramMiniAppJourney(browser);
    await verifyListingLifecycle(browser);
    await verifyOpeningHoursSchedule(browser);
    await verifyMobileCart(browser);
    await verifyBusinessInsights(browser);
    await verifyProductCollections(browser);
    await verifyWholesalePartnerships(browser);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exit(1);
});