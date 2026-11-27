const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim()
const secret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim()
const verifyOnly = process.argv.includes('--verify-only')
const expectedUsername = 'MudaalaMerchantbot'

if (!token) {
  console.error('Set TELEGRAM_BOT_TOKEN in the environment.')
  process.exit(1)
}
if (!/^\\d+:[A-Za-z0-9_-]+$/.test(token)) {
  console.error('TELEGRAM_BOT_TOKEN has an invalid format. Copy the current API token from BotFather.')
  process.exit(1)
}
if (!verifyOnly && !secret) {
  console.error('Set TELEGRAM_WEBHOOK_SECRET in the environment.')
  process.exit(1)
}
if (!verifyOnly && !/^[A-Za-z0-9_-]{1,256}$/.test(secret)) {
  console.error('TELEGRAM_WEBHOOK_SECRET must be 1–256 characters using letters, numbers, _ or -.')
  process.exit(1)
}

async function telegram(method, body) {
  const response = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || result?.ok !== true) {
    throw new Error('Telegram ' + method + ' failed: ' + (result?.description || 'HTTP ' + response.status))
  }
  return result.result
}

try {
  // Validate both the token and the bot identity before touching Worker secrets.
  const bot = await telegram('getMe')
  if ((bot?.username || '').toLowerCase() !== expectedUsername.toLowerCase()) {
    throw new Error('The supplied token belongs to @' + (bot?.username || 'an unknown bot') + ', not @' + expectedUsername + '.')
  }

  if (verifyOnly) {
    console.log('Verified Telegram credentials for @' + expectedUsername + '.')
  } else {
    await telegram('setWebhook', {
      url: 'https://mudaala.store/api/telegram/webhook',
      secret_token: secret,
      allowed_updates: ['message', 'callback_query', 'inline_query'],
      drop_pending_updates: false,
    })
    console.log('Telegram webhook registered for https://mudaala.store/api/telegram/webhook')
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  if (/unauthorized/i.test(message)) {
    console.error('Telegram rejected TELEGRAM_BOT_TOKEN as Unauthorized. Update the GitHub Actions secret with the current BotFather API token for @' + expectedUsername + ', then rerun this workflow.')
  } else {
    console.error('Telegram setup failed: ' + message)
  }
  process.exit(1)
}
