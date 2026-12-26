/**
 * End-to-end browser regression for every notification-centre action.
 * Runs only against the disposable CI database and local Next server.
 */
const base = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '')
const timeout = 20000

async function waitForApi(page, method, pathname) {
  const response = await page.waitForResponse((item) =>
    item.request().method() === method && new URL(item.url()).pathname === pathname,
  { timeout })
  if (!response.ok()) {
    throw new Error(method + ' ' + pathname + ' failed: HTTP ' + response.status() + ' ' + (await response.text()).slice(0, 300))
  }
  return response
}

async function main() {
  const [{ PrismaClient }, { PrismaPg }, { randomBytes, randomInt }] = await Promise.all([
    import('@prisma/client'),
    import('@prisma/adapter-pg'),
    import('node:crypto'),
  ])
  // This repository generates Prisma's client engine, so browser tests must
  // provide the same PostgreSQL driver adapter used by the application.
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 5 })
  const prisma = new PrismaClient({ adapter })
  const { chromium } = await import('/tmp/mudaala-browser-test/node_modules/playwright/index.mjs')
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  const browserErrors = []
  page.on('pageerror', (error) => browserErrors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') browserErrors.push(message.text())
  })
  const phone = '+2567' + String(randomInt(10000000, 100000000))
  let userId = null
  let userCreated = false

  try {
    // Create a disposable account and session directly in the isolated CI
    // database. Do not call public registration here: its per-device/IP
    // account-creation limit is a production security control and must remain
    // enabled during browser regression tests.
    const user = await prisma.user.create({
      data: {
        phone,
        name: 'Notification Button Tester',
        passwordHash: 'test-fixture-no-password-login-' + randomBytes(24).toString('hex'),
      },
      select: { id: true },
    })
    userId = user.id
    userCreated = true

    const sessionToken = randomBytes(32).toString('hex')
    const sessionExpiresAt = new Date(Date.now() + 60 * 60 * 1000)
    await prisma.session.create({
      data: { id: sessionToken, userId, expiresAt: sessionExpiresAt },
    })
    const secure = base.startsWith('https://')
    await context.addCookies([{
      name: 'mudaala_session',
      value: sessionToken,
      url: base,
      httpOnly: true,
      secure,
      sameSite: secure ? 'None' : 'Lax',
      expires: Math.floor(sessionExpiresAt.getTime() / 1000),
    }])

    const profileResponse = await context.request.put(base + '/api/profile', {
      data: {
        businessName: 'Notification Test Shop',
        photoUrl: null,
        category: null,
        description: 'Disposable notification button browser-test shop.',
        county: 'Kampala',
        area: 'Nakawa',
        phone,
        whatsapp: null,
        hours: null,
      },
      headers: { origin: base, referer: base + '/' },
      timeout,
    })
    if (!profileResponse.ok()) {
      throw new Error('Could not create the notification test shop: HTTP ' + profileResponse.status() + ' ' + (await profileResponse.text()).slice(0, 300))
    }

    // This suite covers notification-centre actions, not physical push receipt.
    // Seed persisted test acknowledgement so the inbox test is independent
    // from the mandatory onboarding prompt, which has its own browser assertion.
    const verifiedAt = new Date()
    await prisma.pushSubscription.create({
      data: {
        userId,
        endpoint: 'https://push-fixture.invalid/notification-buttons-' + randomBytes(12).toString('hex'),
        p256dh: 'A'.repeat(87),
        auth: 'B'.repeat(22),
        testPushAcceptedAt: verifiedAt,
        testPushAcknowledgedAt: verifiedAt,
        userAgent: 'Mudaala notification-centre browser fixture',
      },
    })

    // The first profile save creates a real Growth Welcome notification.
    const welcome = await prisma.notification.findFirst({
      where: { userId, type: 'GROWTH_WELCOME' },
      orderBy: { createdAt: 'desc' },
    })
    if (!welcome) throw new Error('Shop creation did not generate the expected welcome notification')

    const now = Date.now()
    await prisma.notification.createMany({
      data: [
        {
          userId, type: 'BROWSER_SNOOZE_TEST', category: 'GENERAL', priority: 'NORMAL',
          title: 'Snooze control regression', body: 'Exercise the scheduled reminder and cancellation controls.',
          actionUrl: '/#/publish', actionLabel: 'Open posting',
        },
        {
          userId, type: 'BROWSER_ARCHIVE_TEST', category: 'GENERAL', priority: 'NORMAL',
          title: 'Archive control regression', body: 'Exercise Archive and Restore from the inbox.',
          actionUrl: '/#/publish', actionLabel: 'Open posting',
        },
        {
          userId, type: 'BROWSER_DISMISS_TEST', category: 'GENERAL', priority: 'NORMAL',
          title: 'Dismiss control regression', body: 'Exercise dismissal and verify its persisted state.',
          actionUrl: '/#/publish', actionLabel: 'Open posting',
        },
        {
          userId, type: 'BROWSER_COMPLETE_TEST', category: 'GENERAL', priority: 'NORMAL',
          title: 'Complete control regression', body: 'Exercise Mark done and the Completed tab.',
          actionUrl: '/#/publish', actionLabel: 'Open posting',
        },
        {
          userId, type: 'BROWSER_ENQUIRY_LINK_TEST', category: 'SOCIAL', priority: 'NORMAL',
          title: 'Enquiry destination regression', body: 'Exercise the enquiry hash destination.',
          actionUrl: '/#/enquiries', actionLabel: 'Open enquiry',
        },
        {
          userId, type: 'BROWSER_SALE_CONFIRMATION_LINK_TEST', category: 'SOCIAL', priority: 'NORMAL',
          title: 'Purchase confirmation destination regression', body: 'Exercise the absolute buyer confirmation destination.',
          actionUrl: base + '/sale-confirmation/' + 'A'.repeat(43), actionLabel: 'Confirm purchase',
        },
        ...Array.from({ length: 55 }, (_, index) => ({
          userId,
          type: 'BROWSER_HISTORY_TEST_' + index,
          category: 'GENERAL',
          priority: 'NORMAL',
          title: 'Older notification ' + index,
          body: 'Disposable history row for inbox pagination.',
          read: false,
          createdAt: new Date(now - (index + 60) * 1000),
        })),
      ],
    })

    const sessionCheck = await context.request.get(base + '/api/auth/me', { timeout })
    const sessionPayload = sessionCheck.ok() ? await sessionCheck.json() : null
    if (!sessionCheck.ok() || sessionPayload?.user?.id !== userId) {
      throw new Error('Disposable browser-test session was not recognized by /api/auth/me: HTTP ' + sessionCheck.status() + ' ' + JSON.stringify(sessionPayload).slice(0, 300))
    }

    const inboxResponsePromise = page.waitForResponse((response) =>
      response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/notifications',
    { timeout })
    await page.goto(base + '/#/notifications', { waitUntil: 'domcontentloaded', timeout: 60000 })
    const inboxResponse = await inboxResponsePromise
    if (!inboxResponse.ok()) throw new Error('Notification inbox failed to load: HTTP ' + inboxResponse.status())

    // The shop fixture has a persisted verified-device acknowledgement. The
    // normal first-run dialog is therefore dismissible while this suite tests
    // the notification centre itself.
    const welcomeDialog = page.getByRole('dialog').filter({ hasText: 'Welcome to Mudaala,' })
    await welcomeDialog.waitFor({ state: 'visible', timeout })
    await welcomeDialog.getByRole('button', { name: 'Later', exact: true }).click()
    await welcomeDialog.waitFor({ state: 'hidden', timeout })

    try {
      await page.getByRole('heading', { name: 'Your notifications', exact: true }).waitFor({ state: 'visible', timeout })
    } catch (error) {
      const bodyText = await page.locator('body').innerText().catch(() => '[body text unavailable]')
      throw new Error('Notification view did not render its inbox heading. ' + JSON.stringify({
        url: page.url(),
        sessionUserId: sessionPayload.user.id,
        inboxStatus: inboxResponse.status(),
        bodyText: bodyText.slice(0, 1400),
        headingElements: await page.locator('h1,h2,h3').evaluateAll((nodes) => nodes.map((node) => ({
          tag: node.tagName,
          text: node.textContent?.trim() ?? '',
          ariaHidden: node.getAttribute('aria-hidden'),
          hidden: node.getAttribute('hidden') !== null,
          html: node.outerHTML.slice(0, 500),
        }))),
        headingRoleMatches: await page.getByRole('heading').allTextContents(),
        exactTextMatches: await page.getByText('Your notifications', { exact: true }).count(),
        browserErrors: browserErrors.slice(-12),
        cause: error instanceof Error ? error.message : String(error),
      }))
    }

    // The production-like CI environment intentionally has no VAPID secrets.
    // A configured error state must expose a working Retry setup control.
    const retrySetup = page.getByRole('button', { name: 'Retry setup', exact: true })
    const pushSetupResponse = await context.request.get(base + '/api/push-subscriptions', { timeout })
    if (pushSetupResponse.status() === 503) {
      await retrySetup.waitFor({ state: 'visible', timeout })
      const retryResponsePromise = page.waitForResponse((response) =>
        response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/push-subscriptions',
      { timeout })
      await retrySetup.click()
      const retryResponse = await retryResponsePromise
      if (retryResponse.status() !== 503) throw new Error('Retry setup did not report the current VAPID configuration status')
      await retrySetup.waitFor({ state: 'visible', timeout })
    } else if (pushSetupResponse.ok()) {
      // Configured CI can legitimately render the normal permission state.
      await page.getByText(/Get Mudaala alerts on this device|This device is set up/i).waitFor({ state: 'visible', timeout })
    } else {
      throw new Error('Unexpected push-setup status in browser test: HTTP ' + pushSetupResponse.status())
    }

    // Back and the mobile Alerts navigation must both open the same inbox.
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await page.waitForFunction(() => window.location.hash === '#/browse', null, { timeout })
    await page.getByRole('button', { name: /Alerts/ }).click()
    await page.waitForFunction(() => window.location.hash === '#/notifications', null, { timeout })
    await page.getByRole('heading', { name: 'Your notifications', exact: true }).waitFor({ state: 'visible', timeout })

    // Exercise every category tab.
    for (const tabName of ['New', 'Action needed', 'Scheduled', 'Completed', 'Archived']) {
      await page.getByRole('tab', { name: new RegExp(tabName) }).click()
      await page.getByRole('tab', { name: new RegExp(tabName) }).waitFor({ state: 'visible', timeout })
    }
    await page.getByRole('tab', { name: /New/ }).click()

    // Remind me -> 15 min -> Scheduled -> Cancel reminder.
    const snoozeCard = page.locator('article').filter({ hasText: 'Snooze control regression' })
    await snoozeCard.waitFor({ state: 'visible', timeout })
    await snoozeCard.locator('summary').click()
    await snoozeCard.getByRole('button', { name: 'Remind me' }).click()
    const snoozeResponsePromise = waitForApi(page, 'PATCH', '/api/notifications/' + (await prisma.notification.findFirst({ where: { userId, type: 'BROWSER_SNOOZE_TEST' }, select: { id: true } })).id + '/lifecycle')
    await snoozeCard.getByRole('button', { name: '15 min', exact: true }).click()
    await snoozeResponsePromise
    await page.getByRole('tab', { name: /Scheduled/ }).click()
    await snoozeCard.getByText(/Reminder scheduled for/).waitFor({ state: 'visible', timeout })
    const snoozeRecord = await prisma.notification.findFirst({ where: { userId, type: 'BROWSER_SNOOZE_TEST' } })
    if (!snoozeRecord?.snoozedUntil || !snoozeRecord.read) throw new Error('The selected snooze was not persisted')
    const cancelReminderResponse = page.waitForResponse((response) =>
      response.request().method() === 'PATCH' && new URL(response.url()).pathname.endsWith('/lifecycle'),
    { timeout })
    await snoozeCard.getByRole('button', { name: 'Cancel reminder' }).click()
    const cancelResponse = await cancelReminderResponse
    if (!cancelResponse.ok()) throw new Error('Cancel reminder failed: HTTP ' + cancelResponse.status())
    const cancelledReminder = await prisma.notification.findFirst({ where: { userId, type: 'BROWSER_SNOOZE_TEST' } })
    if (cancelledReminder?.snoozedUntil || cancelledReminder?.read) throw new Error('Cancel reminder did not restore the alert to unread New state')
    await snoozeCard.waitFor({ state: 'detached', timeout })

    // Archive and Restore must move the same row between tabs.
    await page.getByRole('tab', { name: /New/ }).click()
    const archiveCard = page.locator('article').filter({ hasText: 'Archive control regression' })
    await archiveCard.waitFor({ state: 'visible', timeout })
    await archiveCard.locator('summary').click()
    const archiveResponsePromise = page.waitForResponse((response) =>
      response.request().method() === 'PATCH' && new URL(response.url()).pathname.endsWith('/lifecycle'),
    { timeout })
    await archiveCard.getByRole('button', { name: 'Archive', exact: true }).click()
    const archiveResponse = await archiveResponsePromise
    if (!archiveResponse.ok()) throw new Error('Archive failed: HTTP ' + archiveResponse.status())
    await page.getByRole('tab', { name: /Archived/ }).click()
    await archiveCard.waitFor({ state: 'visible', timeout })
    const restoreResponsePromise = page.waitForResponse((response) =>
      response.request().method() === 'PATCH' && new URL(response.url()).pathname.endsWith('/lifecycle'),
    { timeout })
    await archiveCard.getByRole('button', { name: 'Restore', exact: true }).click()
    const restoreResponse = await restoreResponsePromise
    if (!restoreResponse.ok()) throw new Error('Restore failed: HTTP ' + restoreResponse.status())
    const restoredArchive = await prisma.notification.findFirst({ where: { userId, type: 'BROWSER_ARCHIVE_TEST' } })
    if (restoredArchive?.archivedAt || restoredArchive?.read) throw new Error('Restore did not return the alert to unread active state')

    // Dismiss must persist without leaking back into active tabs.
    await page.getByRole('tab', { name: /New/ }).click()
    const dismissCard = page.locator('article').filter({ hasText: 'Dismiss control regression' })
    await dismissCard.waitFor({ state: 'visible', timeout })
    await dismissCard.locator('summary').click()
    const dismissResponsePromise = page.waitForResponse((response) =>
      response.request().method() === 'PATCH' && new URL(response.url()).pathname.endsWith('/lifecycle'),
    { timeout })
    await dismissCard.getByRole('button', { name: 'Dismiss', exact: true }).click()
    const dismissResponse = await dismissResponsePromise
    if (!dismissResponse.ok()) throw new Error('Dismiss failed: HTTP ' + dismissResponse.status())
    const dismissed = await prisma.notification.findFirst({ where: { userId, type: 'BROWSER_DISMISS_TEST' } })
    if (!dismissed?.dismissedAt || !dismissed.read) throw new Error('Dismiss did not persist the dismissed state')

    // Mark done must move an actionable alert into Completed.
    const completeCard = page.locator('article').filter({ hasText: 'Complete control regression' })
    await completeCard.waitFor({ state: 'visible', timeout })
    const completeResponsePromise = page.waitForResponse((response) =>
      response.request().method() === 'PATCH' && new URL(response.url()).pathname.endsWith('/lifecycle'),
    { timeout })
    await completeCard.getByRole('button', { name: 'Mark done', exact: true }).click()
    const completeResponse = await completeResponsePromise
    if (!completeResponse.ok()) throw new Error('Mark done failed: HTTP ' + completeResponse.status())
    await page.getByRole('tab', { name: /Completed/ }).click()
    await completeCard.waitFor({ state: 'visible', timeout })
    const completed = await prisma.notification.findFirst({ where: { userId, type: 'BROWSER_COMPLETE_TEST' } })
    if (!completed?.completedAt || !completed.read) throw new Error('Mark done did not persist completion state')

    // Open action must handle a real application hash route and update read state.
    await page.getByRole('tab', { name: /New/ }).click()
    const welcomeCard = page.locator('article').filter({ hasText: 'Welcome to Mudaala, Notification Test Shop' })
    await welcomeCard.waitFor({ state: 'visible', timeout })
    const openActionResponsePromise = page.waitForResponse((response) =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/notifications/mark-read',
    { timeout })
    await welcomeCard.getByRole('button', { name: 'Open my shop', exact: true }).click()
    await openActionResponsePromise
    await page.waitForFunction(() => window.location.hash.startsWith('#/shop/'), null, { timeout })
    const welcomeAfterOpen = await prisma.notification.findFirst({ where: { userId, type: 'GROWTH_WELCOME' } })
    if (!welcomeAfterOpen?.read) throw new Error('Opening the welcome action did not mark it read')
    await page.goto(base + '/#/notifications', { waitUntil: 'domcontentloaded', timeout: 60000 })
    await page.getByRole('heading', { name: 'Your notifications', exact: true }).waitFor({ state: 'visible', timeout })

    // A standard app hash route must open the enquiry workspace.
    await page.getByRole('tab', { name: /New/ }).click()
    const enquiryCard = page.locator('article').filter({ hasText: 'Enquiry destination regression' })
    await enquiryCard.waitFor({ state: 'visible', timeout })
    await enquiryCard.getByRole('button', { name: 'Open enquiry', exact: true }).click()
    // Enquiries now opens the merchant Messages workspace; the legacy
    // #/enquiries hash is still accepted on inbound links, but navigation
    // writes the canonical #/messages/merchant destination.
    try {
      await page.waitForFunction(() => window.location.hash === '#/messages/merchant', null, { timeout })
    } catch (error) {
      const routeState = await page.evaluate(() => ({
        hash: window.location.hash,
        view: document.querySelector('[data-mudaala-view]')?.getAttribute('data-mudaala-view') ?? null,
        heading: document.querySelector('h1')?.textContent?.trim() ?? null,
      }))
      const enquiryFixture = await prisma.notification.findFirst({
        where: { userId, type: 'BROWSER_ENQUIRY_LINK_TEST' },
        select: { actionUrl: true, read: true },
      })
      throw new Error(
        `Open enquiry did not reach the canonical merchant Messages route: ${JSON.stringify({ routeState, enquiryFixture, browserErrors: browserErrors.slice(-8), cause: error instanceof Error ? error.message : String(error) })}`,
      )
    }

    // Absolute same-origin purchase-confirmation links must be normalized to
    // the app's internal route instead of falling back to the notification inbox.
    await page.goto(base + '/#/notifications', { waitUntil: 'domcontentloaded', timeout: 60000 })
    await page.getByRole('heading', { name: 'Your notifications', exact: true }).waitFor({ state: 'visible', timeout })
    await page.getByRole('tab', { name: /New/ }).click()
    const confirmationCard = page.locator('article').filter({ hasText: 'Purchase confirmation destination regression' })
    await confirmationCard.waitFor({ state: 'visible', timeout })
    const confirmationToken = 'A'.repeat(43)
    await confirmationCard.getByRole('button', { name: 'Confirm purchase', exact: true }).click()
    await page.waitForURL((url) => url.pathname === '/sale-confirmation/' + confirmationToken, { timeout })
    await page.goto(base + '/#/notifications', { waitUntil: 'domcontentloaded', timeout: 60000 })
    await page.getByRole('heading', { name: 'Your notifications', exact: true }).waitFor({ state: 'visible', timeout })

    // The first page has a Load older alerts control and the second cursor page
    // must append without dropping the visible list.
    await page.getByRole('tab', { name: /New/ }).click()
    await page.getByRole('button', { name: 'Load older alerts', exact: true }).waitFor({ state: 'visible', timeout })
    await page.getByRole('button', { name: 'Load older alerts', exact: true }).click()
    await page.getByText('Older notification 54', { exact: true }).waitFor({ state: 'visible', timeout })

    // Read all must update the entire account, including rows on older pages.
    const readAll = page.getByRole('button', { name: 'Mark all notifications as read', exact: true })
    await readAll.waitFor({ state: 'visible', timeout })
    const readAllResponsePromise = page.waitForResponse((response) =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/notifications/mark-read',
    { timeout })
    await readAll.click()
    const readAllResponse = await readAllResponsePromise
    if (!readAllResponse.ok()) throw new Error('Read all failed: HTTP ' + readAllResponse.status())
    const unreadAfterReadAll = await prisma.notification.count({ where: { userId, read: false } })
    if (unreadAfterReadAll !== 0) throw new Error('Read all left ' + unreadAfterReadAll + ' unread notifications')

    // Clear is destructive only after confirmation; cancelling must leave rows.
    const clearButton = page.getByRole('button', { name: 'Clear all alerts', exact: true })
    await clearButton.click()
    const confirmation = page.getByRole('alertdialog')
    await confirmation.waitFor({ state: 'visible', timeout })
    await confirmation.getByRole('button', { name: 'Keep them', exact: true }).click()
    await confirmation.waitFor({ state: 'hidden', timeout })
    const remainingAfterCancel = await prisma.notification.count({ where: { userId } })
    if (remainingAfterCancel === 0) throw new Error('Keep them unexpectedly deleted notification history')

    await clearButton.click()
    await confirmation.waitFor({ state: 'visible', timeout })
    const clearResponsePromise = page.waitForResponse((response) =>
      response.request().method() === 'DELETE' && new URL(response.url()).pathname === '/api/notifications',
    { timeout })
    await confirmation.getByRole('button', { name: 'Clear alerts', exact: true }).click()
    const clearResponse = await clearResponsePromise
    if (!clearResponse.ok()) throw new Error('Clear all failed: HTTP ' + clearResponse.status())
    const remainingAfterClear = await prisma.notification.count({ where: { userId } })
    if (remainingAfterClear !== 0) throw new Error('Clear all left ' + remainingAfterClear + ' notification records')
    await page.getByText('No alerts yet', { exact: true }).waitFor({ state: 'visible', timeout })

    console.log(JSON.stringify({
      notificationButtonsBrowser: 'pass',
      navigation: 'Back and mobile Alerts both reach the inbox',
      categories: 'New, Action needed, Scheduled, Completed and Archived tabs switch',
      lifecycle: 'Snooze/cancel, Archive/Restore, Dismiss and Mark done persist',
      openAction: 'Welcome deep link opens the shop and marks the alert read',
      history: 'Load older alerts appends the cursor page',
      bulkActions: 'Read all and confirmed Clear all persist across all pages',
      pushRecovery: pushSetupResponse.status(),
    }, null, 2))
  } finally {
    // Cascade deletion removes the fixture's profile, notifications and
    // session without depending on a real password or production account API.
    if (userCreated && userId) {
      await prisma.user.delete({ where: { id: userId } }).catch(() => undefined)
    }
    await context.close()
    await browser.close()
    await prisma.$disconnect()
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack || error.message : String(error))
  process.exit(1)
})
