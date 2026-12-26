'use client'

import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { BellRing, BellOff, CheckCircle2, CircleAlert, LoaderCircle, Send, Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { apiGet, apiPost, apiFetch } from '@/lib/client'

type PublicKeyResponse = { publicKey: string }
type ControlVariant = 'prominent' | 'compact'

function decodeApplicationServerKey(value: string): Uint8Array {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=')
  const binary = atob(base64)
  const decoded = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  if (decoded.length !== 65 || decoded[0] !== 4) throw new Error('Mudaala could not read its device-alert key.')
  return decoded
}

function serializeSubscription(subscription: PushSubscription) {
  return {
    ...subscription.toJSON(),
    expirationTime: subscription.expirationTime,
  }
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

export function PushNotificationControl({ variant = 'compact' }: { variant?: ControlVariant }) {
  const queryClient = useQueryClient()
  const [configured, setConfigured] = useState<boolean | null>(null)
  const [supported, setSupported] = useState(false)
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('default')
  const [enabled, setEnabled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testAwaitingConfirmation, setTestAwaitingConfirmation] = useState(false)
  const [message, setMessage] = useState('')
  const [supportMessage, setSupportMessage] = useState('')
  const [showInstructions, setShowInstructions] = useState(false)

  useEffect(() => {
    let cancelled = false
    let configurationReady = false
    let configurationCheck: Promise<void> | null = null

    async function ensureConfigured() {
      if (configurationReady) return
      if (!configurationCheck) {
        configurationCheck = apiGet<PublicKeyResponse>('/api/push-subscriptions').then(() => {
          configurationReady = true
          if (!cancelled) setConfigured(true)
        }).catch((error: unknown) => {
          configurationCheck = null
          throw error
        })
      }
      await configurationCheck
    }

    async function refreshStatus(syncExisting = false) {
      const isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
        || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
      const standalone = window.matchMedia('(display-mode: standalone)').matches
        || Boolean((navigator as Navigator & { standalone?: boolean }).standalone)

      if (isAppleMobile && !standalone) {
        if (!cancelled) {
          setSupported(false)
          setPermission('unsupported')
          setConfigured(false)
          setSupportMessage('On iPhone or iPad, open Mudaala in Safari, tap Share, choose Add to Home Screen, then open the Mudaala icon. Return here to turn on alerts.')
        }
        return
      }

      const available = 'serviceWorker' in navigator
        && 'PushManager' in window
        && 'Notification' in window

      if (!available) {
        if (!cancelled) {
          setSupported(false)
          setPermission('unsupported')
          setConfigured(false)
          setSupportMessage('This browser cannot show Mudaala device alerts. Open Mudaala in Chrome, Edge, Firefox or Safari; your in-app notification centre will still work.')
        }
        return
      }

      if (!cancelled) {
        setSupported(true)
        setPermission(Notification.permission)
      }

      try {
        await ensureConfigured()
        if (cancelled) return

        const registration = await navigator.serviceWorker.getRegistration('/')
        const subscription = await registration?.pushManager.getSubscription()
        if (Notification.permission !== 'granted') {
          if (subscription) {
            await apiFetch('/api/push-subscriptions', {
              method: 'DELETE',
              body: JSON.stringify({ endpoint: subscription.endpoint }),
            }).catch(() => undefined)
            await subscription.unsubscribe().catch(() => false)
          }
          if (!cancelled) setEnabled(false)
          return
        }
        if (!subscription) {
          if (!cancelled) setEnabled(false)
          return
        }

        // Re-save only on the first mount so an authorized browser endpoint
        // can recover after sign-in, without writing on every tab focus.
        if (syncExisting) await apiPost('/api/push-subscriptions', serializeSubscription(subscription))
        if (!cancelled) {
          setEnabled(true)
          if (syncExisting) {
            setMessage('')
            await queryClient.invalidateQueries({ queryKey: ['profile'] })
          }
        }
      } catch (error) {
        if (!cancelled) {
          const status = error && typeof error === 'object' && 'status' in error
            ? (error as { status?: number }).status
            : undefined
          // Only the endpoint's explicit 503 means the server-side VAPID
          // configuration failed. Auth, transient API and network failures
          // must not be mislabeled as a broken secure-push setup.
          if (status === 503) {
            setConfigured(false)
            setMessage(error instanceof Error ? error.message : 'Device alerts are not configured on the server.')
          } else {
            setConfigured(true)
            setMessage(status === 401
              ? 'Please sign in again to check device alerts. Your in-app notification centre remains available.'
              : 'Mudaala could not reach the device-alert service. Please try again; your in-app alerts remain available.')
          }
          setEnabled(false)
        }
      }
    }

    void refreshStatus(true)
    const onFocus = () => { void refreshStatus() }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void refreshStatus()
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      cancelled = true
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [])

  async function retryConfiguration() {
    setBusy(true)
    setMessage('Checking Mudaala secure device-alert setup…')
    try {
      const { publicKey } = await apiGet<PublicKeyResponse>('/api/push-subscriptions')
      const applicationServerKey = decodeApplicationServerKey(publicKey)
      setConfigured(true)
      setPermission(Notification.permission)

      const registration = await navigator.serviceWorker.getRegistration('/')
      const subscription = await registration?.pushManager.getSubscription()
      if (subscription && Notification.permission === 'granted') {
        const existingKey = subscription.options.applicationServerKey
        if (existingKey && !sameBytes(new Uint8Array(existingKey), applicationServerKey)) {
          setEnabled(false)
          setMessage('Mudaala is configured. This device has an older connection; choose Finish setup to reconnect it.')
          return
        }
        await apiPost('/api/push-subscriptions', serializeSubscription(subscription))
        setEnabled(true)
        setMessage('This device is connected. Send a test alert to confirm the browser service accepts it.')
      } else {
        setEnabled(false)
        setMessage('Mudaala is configured. Turn on phone alerts to connect this device.')
      }
    } catch (error) {
      setConfigured(false)
      setEnabled(false)
      setMessage(error instanceof Error ? error.message : 'Mudaala could not verify device-alert setup. Please retry.')
    } finally {
      setBusy(false)
    }
  }

  async function sendTestAlert(endpoint: string) {
    setTesting(true)
    setTestAwaitingConfirmation(false)
    setMessage('')
    try {
      await apiPost('/api/push-subscriptions/test', { endpoint })
      setTestAwaitingConfirmation(true)
      setMessage('A test alert was accepted for this device. Check the notification area, then confirm below only after you see it.')
      await queryClient.invalidateQueries({ queryKey: ['profile'] })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Mudaala could not send the test alert. Try again.')
      await queryClient.invalidateQueries({ queryKey: ['profile'] })
    } finally {
      setTesting(false)
    }
  }

  async function confirmTestAlert() {
    setTesting(true)
    try {
      const registration = await navigator.serviceWorker.getRegistration('/')
      const subscription = await registration?.pushManager.getSubscription()
      if (!subscription) throw new Error('This device connection is no longer active. Turn alerts on again.')
      await apiPost('/api/push-subscriptions/test', {
        endpoint: subscription.endpoint,
        confirmReceived: true,
      })
      setTestAwaitingConfirmation(false)
      await queryClient.invalidateQueries({ queryKey: ['profile'] })
      setMessage('This device showed the test alert. Shop notifications are now confirmed.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Mudaala could not save your test-alert confirmation.')
    } finally {
      setTesting(false)
    }
  }

  async function testCurrentDevice() {
    try {
      const registration = await navigator.serviceWorker.getRegistration('/')
      const subscription = await registration?.pushManager.getSubscription()
      if (!subscription) {
        setEnabled(false)
        setMessage('This browser no longer has a push subscription. Turn alerts on again to reconnect it.')
        return
      }
      await sendTestAlert(subscription.endpoint)
    } catch {
      setMessage('Mudaala could not reach this device connection. Turn alerts off and on again, then try the test.')
    }
  }

  async function enable() {
    if (permission === 'denied') {
      setShowInstructions(true)
      setMessage('Notifications are blocked for Mudaala in this browser. Allow them in the site settings, then return here.')
      return
    }

    setBusy(true)
    setMessage('')
    try {
      const result = Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission()
      setPermission(result)
      if (result !== 'granted') {
        setMessage(result === 'denied'
          ? 'Notifications are blocked for Mudaala. Open the site settings and change Notifications to Allow.'
          : 'Device alerts are still off. You can turn them on whenever you are ready.')
        if (result === 'denied') setShowInstructions(true)
        return
      }

      const { publicKey } = await apiGet<PublicKeyResponse>('/api/push-subscriptions')
      const applicationServerKey = decodeApplicationServerKey(publicKey)
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      await navigator.serviceWorker.ready
      const activeRegistration = await navigator.serviceWorker.getRegistration('/') ?? registration
      let subscription = await activeRegistration.pushManager.getSubscription()

      // VAPID keys can be rotated. A subscription created with an old public
      // key must be replaced rather than silently treated as enabled.
      const existingKey = subscription?.options.applicationServerKey
      if (subscription && existingKey) {
        const currentKey = new Uint8Array(existingKey)
        if (!sameBytes(currentKey, applicationServerKey)) {
          await apiFetch('/api/push-subscriptions', {
            method: 'DELETE',
            body: JSON.stringify({ endpoint: subscription.endpoint }),
          })
          await subscription.unsubscribe()
          subscription = null
        }
      }

      subscription ??= await activeRegistration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey as unknown as BufferSource,
      })

      await apiPost('/api/push-subscriptions', serializeSubscription(subscription))
      setEnabled(true)
      await queryClient.invalidateQueries({ queryKey: ['profile'] })
      setMessage('Device alerts are on. Sending a test pop-up…')
      await sendTestAlert(subscription.endpoint)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not enable device alerts. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  async function disable() {
    setBusy(true)
    setMessage('')
    try {
      const registration = await navigator.serviceWorker.getRegistration('/')
      const subscription = await registration?.pushManager.getSubscription()
      if (!subscription) {
        setEnabled(false)
        setMessage('Device alerts are already off. Your in-app notification centre will still be available.')
        return
      }

      // Unsubscribe locally first so the button really turns off this device
      // even during a temporary API outage. If server cleanup fails, the stale
      // endpoint will be removed on its next 404/410 response from the push
      // provider; report that distinction instead of pretending nothing changed.
      const browserUnsubscribed = await subscription.unsubscribe()
      if (!browserUnsubscribed) throw new Error('The browser could not remove this device subscription. Check site settings and try again.')
      setEnabled(false)
      setTestAwaitingConfirmation(false)
      try {
        await apiFetch('/api/push-subscriptions', {
          method: 'DELETE',
          body: JSON.stringify({ endpoint: subscription.endpoint }),
        })
        setMessage('Device alerts are off. Your in-app notification centre will still be available.')
      } catch {
        setMessage('Device alerts are off on this browser. Mudaala could not confirm server cleanup yet; the old device endpoint will be retired automatically.')
      } finally {
        await queryClient.invalidateQueries({ queryKey: ['profile'] })
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not turn off device alerts.')
    } finally {
      setBusy(false)
    }
  }

  if (!supported) {
    return (
      <div className={variant === 'prominent' ? 'flex gap-3 rounded-xl border border-[#dfcfaa] bg-[#fbf6e9] p-4' : 'border-t border-[#dfcfaa]/70 pt-3'}>
        <Smartphone className={variant === 'prominent' ? 'mt-0.5 size-5 shrink-0 text-[#174a35]' : 'hidden'} aria-hidden />
        <div>
          {variant === 'prominent' ? <p className="text-sm font-semibold text-[#174a35]">Phone alerts</p> : null}
          <p className="text-[11px] leading-relaxed text-[#6b6c60]">{supportMessage || 'Checking this browser for device-alert support…'}</p>
        </div>
      </div>
    )
  }

  if (configured === false) {
    return (
      <div className={variant === 'prominent' ? 'flex gap-3 rounded-xl border border-[#dfcfaa] bg-[#fbf6e9] p-4' : 'border-t border-[#dfcfaa]/70 pt-3'} role="status">
        <CircleAlert className={variant === 'prominent' ? 'mt-0.5 size-5 shrink-0 text-[#76541b]' : 'hidden'} aria-hidden />
        <div>
          <p className="text-xs font-semibold text-[#174a35]">Device alerts</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-[#6b6c60]">Mudaala cannot confirm the secure push setup right now. Your alerts will still appear in the in-app notification centre. Please try again later.</p>
          {message ? <p className="mt-1 text-[11px] text-[#6b6c60]" aria-live="polite">{message}</p> : null}
          <div className="mt-2">
            <Button type="button" size="sm" variant="outline" className="h-8 border-[#174a35]/25 text-[#174a35]" onClick={() => { void retryConfiguration() }} disabled={busy}>
              {busy ? <LoaderCircle className="mr-1.5 size-3.5 animate-spin" aria-hidden /> : null}
              {busy ? 'Checking setup' : 'Retry setup'}
            </Button>
          </div>
        </div>
      </div>
    )
  }

  const denied = permission === 'denied'
  const title = enabled
    ? testAwaitingConfirmation ? 'Check your notifications' : 'This device is connected'
    : denied ? 'Allow Mudaala in your browser settings' : 'Get Mudaala alerts on this device'
  const description = enabled
    ? testAwaitingConfirmation
      ? 'Mudaala sent a test alert. Confirm only after it appears in your notification area.'
      : 'Useful shop reminders can now appear as phone or desktop notifications, even when Mudaala is closed.'
    : denied
      ? 'Your browser has blocked notifications for this site. Change that setting once, then return here.'
      : 'Turn this on once. Mudaala can show useful shop reminders when you switch apps or close the site.'

  return (
    <section className={variant === 'prominent'
      ? 'rounded-xl border border-[#dfcfaa] bg-[#fbf6e9] p-4'
      : 'border-t border-[#dfcfaa]/70 pt-3'}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-[#e6efe9] text-[#174a35]">
            {enabled ? <CheckCircle2 className="size-5" aria-hidden /> : <BellRing className="size-5" aria-hidden />}
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#174a35]">{title}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-[#6b6c60]">{description}</p>
            {!enabled && !denied ? <p className="mt-1 text-[11px] text-[#6b6c60]">Your browser will ask for permission when you tap the button. Choose Allow.</p> : null}
            {message ? <p className="mt-2 text-[11px] leading-relaxed text-[#174a35]" role="status">{message}</p> : null}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {enabled ? (
            <>
              {testAwaitingConfirmation ? (
                <Button type="button" size="sm" className="h-9 gap-1.5 bg-[#174a35] text-white hover:bg-[#103b2a]" onClick={() => { void confirmTestAlert() }} disabled={testing || busy}>
                  {testing ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> : <CheckCircle2 className="size-3.5" aria-hidden />}
                  {testing ? 'Confirming' : 'I saw the alert'}
                </Button>
              ) : (
                <Button type="button" size="sm" variant="outline" className="h-9 gap-1.5 border-[#174a35]/25 text-[#174a35]" onClick={() => { void testCurrentDevice() }} disabled={testing || busy}>
                  {testing ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> : <Send className="size-3.5" aria-hidden />}
                  {testing ? 'Sending' : 'Send test'}
                </Button>
              )}
              <Button type="button" size="sm" variant="ghost" className="h-9 gap-1.5 text-[#6b6c60]" onClick={() => { void disable() }} disabled={busy || testing}>
                <BellOff className="size-3.5" aria-hidden /> Turn off
              </Button>
            </>
          ) : denied ? (
            <Button type="button" size="sm" variant="outline" className="h-9" onClick={() => setShowInstructions((value) => !value)}>
              {showInstructions ? 'Hide steps' : 'How to allow'}
            </Button>
          ) : (
            <Button type="button" size="sm" className="h-9 gap-1.5 bg-[#174a35] text-white hover:bg-[#103b2a]" onClick={() => { void enable() }} disabled={busy || configured === null}>
              {busy ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> : <BellRing className="size-3.5" aria-hidden />}
              {busy ? 'Please wait' : permission === 'granted' ? 'Finish setup' : 'Turn on phone alerts'}
            </Button>
          )}
        </div>
      </div>

      {showInstructions ? (
        <div className="mt-3 rounded-lg border border-[#dfcfaa]/80 bg-white/60 p-3 text-[11px] leading-relaxed text-[#5f6057]">
          <p className="font-semibold text-[#174a35]">Allow notifications for Mudaala</p>
          <p className="mt-1">On Android or desktop Chrome: open the site controls beside the address, choose Site settings, set Notifications to Allow, then return to Mudaala.</p>
          <p className="mt-1">On an installed iPhone or iPad app: open iOS Settings, choose Notifications, select Mudaala and turn on Allow Notifications.</p>
          <p className="mt-1">The browser or phone controls the final display. Focus and Do Not Disturb can still silence alerts.</p>
        </div>
      ) : null}
    </section>
  )
}
