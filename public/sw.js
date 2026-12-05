/* Mudaala Web Push service worker. Keep this file dependency-free. */
self.addEventListener('push', (event) => {
  let payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch {
    payload = { title: 'Mudaala', body: 'You have a new shop update.' }
  }

  const title = payload.title || 'Mudaala'
  const options = {
    body: payload.body || 'There is something useful to do in your shop.',
    icon: '/mudaala-icon-v3.svg',
    badge: '/mudaala-icon-v3.svg',
    tag: payload.tag || payload.notificationId || 'mudaala-growth',
    renotify: false,
    requireInteraction: payload.priority === 'HIGH',
    data: {
      url: payload.url || '/#/home',
      notificationId: payload.notificationId || null,
    },
    actions: [
      { action: 'open', title: payload.actionLabel || 'Open Mudaala' },
      { action: 'snooze15', title: '15 min' },
      { action: 'snooze30', title: '30 min' },
      { action: 'snooze60', title: '1 hour' },
    ],
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data = event.notification.data || {}
  const snoozeMinutes = { snooze15: 15, snooze30: 30, snooze60: 60 }[event.action]
  const inboxUrl = new URL('/#/notifications', self.location.origin).href

  if (snoozeMinutes && data.notificationId) {
    event.waitUntil((async () => {
      try {
        const response = await fetch('/api/notifications/' + encodeURIComponent(data.notificationId) + '/lifecycle', {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'snooze', minutes: snoozeMinutes }),
        })
        // Closing the OS notification is only safe when the server confirms
        // the reminder was saved. Otherwise reopen the inbox so the user can
        // manage the alert instead of silently losing it.
        if (!response.ok) await self.clients.openWindow(inboxUrl)
      } catch {
        await self.clients.openWindow(inboxUrl)
      }
    })())
    return
  }

  let target
  try {
    target = new URL(data.url || '/#/home', self.location.origin)
  } catch {
    target = new URL(inboxUrl)
  }
  if (target.origin !== self.location.origin) target = new URL(inboxUrl)

  event.waitUntil((async () => {
    if (data.notificationId) {
      // A failed read acknowledgement must not prevent the user from opening
      // the notification's destination. The inbox refresh will show its true state.
      await fetch('/api/notifications/' + encodeURIComponent(data.notificationId) + '/lifecycle', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'read' }),
      }).catch(() => undefined)
    }
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of windows) {
      if ('focus' in client) {
        await client.navigate(target.href)
        return client.focus()
      }
    }
    return self.clients.openWindow(target.href)
  })())
})
