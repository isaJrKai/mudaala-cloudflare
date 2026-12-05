import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

const PREFIX = 'enc:telegram-intake:v1:'

function encryptionKey(): Buffer {
  const secret = process.env.SETTINGS_ENCRYPTION_KEY ?? process.env.SETTINGS_ENC_KEY
  if (!secret && process.env.NODE_ENV === 'production') {
    throw new Error('SETTINGS_ENCRYPTION_KEY is required to encrypt Telegram merchant intake')
  }
  const material = secret
    ? 'mudaala:telegram-intake:storage:v1:' + secret
    : 'mudaala:telegram-intake:storage:fallback:v1:' + (process.env.DATABASE_URL ?? 'local')
  return createHash('sha256').update(material, 'utf8').digest()
}

/** Encrypts temporary merchant evidence before it is stored in AppSetting. */
export function encryptTelegramIntakeValue(plaintext: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return PREFIX + [iv.toString('base64'), cipher.getAuthTag().toString('base64'), ciphertext.toString('base64')].join(':')
}

/** Authenticated decryption fails closed for malformed or tampered records. */
export function decryptTelegramIntakeValue(value: string): string {
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) {
    throw new Error('Telegram intake record is not encrypted with the current format')
  }
  const [ivB64, tagB64, dataB64, extra] = value.slice(PREFIX.length).split(':')
  if (!ivB64 || !tagB64 || !dataB64 || extra !== undefined) throw new Error('Telegram intake ciphertext is malformed')
  const iv = Buffer.from(ivB64, 'base64')
  const tag = Buffer.from(tagB64, 'base64')
  const data = Buffer.from(dataB64, 'base64')
  if (iv.length !== 12 || tag.length !== 16 || !data.length) throw new Error('Telegram intake ciphertext is malformed')
  const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
}
