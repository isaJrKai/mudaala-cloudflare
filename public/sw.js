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
      { action: 'snooze1440', title: 'Tomorrow' },
    ],
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data = event.notification.data || {}
  const snoozeMinutes = { snooze15: 15, snooze30: 30, snooze60: 60, snooze1440: 1440 }[event.action]

  if (snoozeMinutes && data.notificationId) {
    event.waitUntil((async () => {
      try {
        const response = await fetch('/api/notifications/' + encodeURIComponent(data.notificationId) + '/lifecycle', {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'snooze', minutes: snoozeMinutes }),
        })
        if (!response.ok) throw new Error('Snooze request was rejected')
      } catch {
        // The original alert is already closed. Replace it with an actionable
        // error so the user's snooze choice is never silently discarded.
        await self.registration.showNotification('Reminder not changed', {
          body: 'Mudaala could not save that reminder. Open your notification centre and try again.',
          icon: '/mudaala-icon-v3.svg',
          badge: '/mudaala-icon-v3.svg',
          tag: 'mudaala-snooze-error-' + data.notificationId,
          data: { url: '/#/notifications', notificationId: null },
          actions: [{ action: 'open', title: 'Open notifications' }],
        })
      }
    })())
    return
  }

  let target
  try {
    target = new URL(data.url || '/#/home', self.location.origin)
  } catch {
    target = new URL('/#/notifications', self.location.origin)
  }
  if (target.origin !== self.location.origin) target = new URL('/#/notifications', self.location.origin)

  event.waitUntil((async () => {
    if (data.notificationId) {
      try {
        const response = await fetch('/api/notifications/' + encodeURIComponent(data.notificationId) + '/lifecycle', {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'read' }),
        })
        // Opening the destination remains useful even if marking as read fails;
        // the inbox will show the unchanged unread state on the next refresh.
        if (!response.ok) console.warn('[mudaala-sw] could not mark notification as read')
      } catch {
        console.warn('[mudaala-sw] could not reach notification lifecycle API')
      }
    }

    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of windows) {
      if (!('focus' in client)) continue
      try {
        await client.navigate(target.href)
      } catch {
        // Fall through to opening a fresh same-origin window.
      }
      return client.focus()
    }
    return self.clients.openWindow(target.href)
  })())
})
