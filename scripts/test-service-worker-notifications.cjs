let assert
let vm
let source


function createHarness(fetchImplementation, clients = []) {
  const handlers = {}
  const shown = []
  const navigated = []
  let opened = null
  const self = {
    location: { origin: 'https://mudaala.store' },
    addEventListener(name, handler) { handlers[name] = handler },
    registration: {
      async showNotification(title, options) {
        shown.push({ title, options })
      },
    },
    clients: {
      async matchAll() { return clients },
      async openWindow(url) { opened = url; return { url } },
    },
  }
  vm.runInNewContext(source, {
    self,
    fetch: fetchImplementation,
    URL,
    encodeURIComponent,
    console: { warn() {} },
  })
  return { handlers, shown, navigated, get opened() { return opened } }
}

async function run() {
  const assertModule = await import('node:assert/strict')
  const fsModule = await import('node:fs')
  vm = await import('node:vm')
  assert = assertModule.default
  source = fsModule.readFileSync('public/sw.js', 'utf8')

  const payloadHarness = createHarness(async () => ({ ok: true }))
  let pushPromise
  payloadHarness.handlers.push({
    data: { json: () => ({ title: 'Test alert', body: 'Test body', url: '/#/notifications', notificationId: 'notification-1' }) },
    waitUntil(promise) { pushPromise = promise },
  })
  await pushPromise
  const actions = payloadHarness.shown[0].options.actions.map((action) => action.action)
  for (const action of ['open', 'snooze15', 'snooze30', 'snooze60', 'snooze1440']) {
    assert(actions.includes(action), 'push payload must expose action ' + action)
  }

  let snoozeRequest = null
  const snoozeHarness = createHarness(async (url, options) => {
    snoozeRequest = { url, options }
    return { ok: true }
  })
  let snoozePromise
  snoozeHarness.handlers.notificationclick({
    action: 'snooze1440',
    notification: { data: { notificationId: 'snooze-id' }, close() {} },
    waitUntil(promise) { snoozePromise = promise },
  })
  await snoozePromise
  assert.equal(snoozeRequest.options.method, 'PATCH')
  assert.equal(JSON.parse(snoozeRequest.options.body).action, 'snooze')
  assert.equal(JSON.parse(snoozeRequest.options.body).minutes, 1440)
  assert(snoozeRequest.url.endsWith('/snooze-id/lifecycle'))

  const failedSnoozeHarness = createHarness(async () => ({ ok: false, status: 503 }))
  let failedSnoozePromise
  failedSnoozeHarness.handlers.notificationclick({
    action: 'snooze15',
    notification: { data: { notificationId: 'failed-snooze-id' }, close() {} },
    waitUntil(promise) { failedSnoozePromise = promise },
  })
  await failedSnoozePromise
  assert.equal(failedSnoozeHarness.shown[0].title, 'Reminder not changed')
  assert.match(failedSnoozeHarness.shown[0].options.body, /could not save/i)
  assert.equal(failedSnoozeHarness.shown[0].options.data.url, '/#/notifications')

  let readRequest = null
  const windowClient = {
    async navigate(url) { windowClient.url = url },
    async focus() { windowClient.focused = true },
  }
  const openHarness = createHarness(async (url, options) => {
    readRequest = { url, options }
    return { ok: false, status: 500 }
  }, [windowClient])
  let openPromise
  openHarness.handlers.notificationclick({
    action: 'open',
    notification: { data: { notificationId: 'open-id', url: '/sale-confirmation/abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH' }, close() {} },
    waitUntil(promise) { openPromise = promise },
  })
  await openPromise
  assert.equal(readRequest.options.method, 'PATCH')
  assert.equal(JSON.parse(readRequest.options.body).action, 'read')
  assert.equal(windowClient.url, 'https://mudaala.store/sale-confirmation/abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH')
  assert.equal(windowClient.focused, true)

  const untrustedHarness = createHarness(async () => ({ ok: true }))
  let untrustedPromise
  untrustedHarness.handlers.notificationclick({
    action: 'open',
    notification: { data: { notificationId: null, url: 'https://example.invalid/phishing' }, close() {} },
    waitUntil(promise) { untrustedPromise = promise },
  })
  await untrustedPromise
  assert.equal(untrustedHarness.opened, 'https://mudaala.store/#/notifications')

  console.log('Service worker notification actions passed: push actions, all snooze durations, failed-snooze recovery, read/open and untrusted-destination fallback.')
}

run().catch((error) => {
  console.error(error.stack || error.message || String(error))
  process.exit(1)
})
