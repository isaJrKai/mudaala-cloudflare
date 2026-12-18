/* Mudaala Web Push and PWA share-target service worker. Keep dependency-free. */

// Android/Chromium installed-PWA share target: accept a photo from Gallery,
// WhatsApp or another app, then send it through Mudaala's existing authenticated
// upload endpoint. The server performs magic-byte validation, metadata stripping
// and image moderation before publishing the photo.
self.addEventListener('fetch', (event) => {
  const requestUrl = new URL(event.request.url)
  if (
    event.request.method !== 'POST' ||
    requestUrl.origin !== self.location.origin ||
    requestUrl.pathname !== '/selling-now/share'
  ) return

  event.respondWith((async () => {
    const redirectWithError = (reason) => {
      const destination = new URL('/', self.location.origin)
      destination.searchParams.set('sellingNowShareError', reason)
      destination.hash = '/home'
      return Response.redirect(destination.href, 303)
    }

    try {
      const incoming = await event.request.formData()
      const sharedPhoto = incoming.getAll('photo').find((value) =>
        value && typeof value === 'object' &&
        typeof value.arrayBuffer === 'function' &&
        typeof value.size === 'number',
      )
      if (!sharedPhoto) return redirectWithError('photo')
      if (sharedPhoto.size < 1 || sharedPhoto.size > 8 * 1024 * 1024) {
        return redirectWithError('size')
      }

      const uploadForm = new FormData()
      uploadForm.append('file', sharedPhoto, sharedPhoto.name || 'shared-product-photo')
      const uploadResponse = await fetch(new URL('/api/upload/local', self.location.origin), {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        body: uploadForm,
      })
      if (!uploadResponse.ok) {
        return redirectWithError(uploadResponse.status === 401 || uploadResponse.status === 403 ? 'account' : 'upload')
      }

      const uploaded = await uploadResponse.json()
      if (!uploaded || typeof uploaded.url !== 'string' || uploaded.url.length > 2048) {
        return redirectWithError('upload')
      }
      let uploadedUrl
      try {
        uploadedUrl = new URL(uploaded.url, self.location.origin)
      } catch {
        return redirectWithError('upload')
      }
      if (
        uploadedUrl.protocol !== 'https:' &&
        !(uploadedUrl.protocol === 'http:' && uploadedUrl.origin === self.location.origin)
      ) {
        return redirectWithError('upload')
      }

      const destination = new URL('/', self.location.origin)
      destination.searchParams.set('sellingNowPhoto', uploadedUrl.href.startsWith(self.location.origin) ? uploadedUrl.pathname + uploadedUrl.search : uploadedUrl.href)
      const sharedTitle = incoming.get('title')
      const sharedText = incoming.get('text')
      if (typeof sharedTitle === 'string' && sharedTitle.trim()) {
        destination.searchParams.set('sellingNowTitle', sharedTitle.trim().slice(0, 80))
      }
      if (typeof sharedText === 'string' && sharedText.trim()) {
        destination.searchParams.set('sellingNowText', sharedText.trim().slice(0, 300))
      }
      destination.hash = '/home'
      return Response.redirect(destination.href, 303)
    } catch {
      return redirectWithError('upload')
    }
  })())
})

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
