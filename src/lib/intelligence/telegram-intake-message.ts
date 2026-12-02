import type { TelegramIntakeEvidence } from './telegram-intake-session'

export interface TelegramIntakeMessageLike {
  message_id?: number
  date?: number
  text?: string
  caption?: string
  photo?: Array<{ file_id?: string; file_unique_id?: string; file_size?: number; width?: number; height?: number }>
  document?: { file_id?: string; file_unique_id?: string; file_name?: string; mime_type?: string; file_size?: number }
  voice?: { file_id?: string; file_unique_id?: string; mime_type?: string; file_size?: number }
  location?: { latitude?: number; longitude?: number }
}

/** Convert one Telegram message into a bounded, provenance-preserving evidence item. */
export function telegramIntakeEvidenceFromMessage(
  message: TelegramIntakeMessageLike,
  receivedAt = new Date(),
): TelegramIntakeEvidence | null {
  const messageId = message.message_id
  if (!Number.isSafeInteger(messageId) || !messageId || messageId < 1) return null
  const telegramDate = typeof message.date === 'number' && Number.isSafeInteger(message.date) && message.date > 0
    ? new Date(message.date * 1000)
    : null
  const observedAt = telegramDate && Number.isFinite(telegramDate.getTime())
    ? telegramDate.toISOString()
    : receivedAt.toISOString()
  const caption = typeof message.caption === 'string' ? message.caption.trim().slice(0, 1000) : undefined
  const text = typeof message.text === 'string' ? message.text.trim().slice(0, 4000) : undefined

  if (message.photo?.length) {
    const photo = [...message.photo].reverse().find((item) => typeof item.file_id === 'string' && item.file_id.length > 0)
    if (!photo?.file_id || photo.file_id.length > 512 || (photo.file_unique_id && photo.file_unique_id.length > 128)) return null
    return {
      id: String(messageId) + ':photo',
      messageId,
      kind: 'photo',
      source: caption ? 'telegram_caption' : 'telegram_photo',
      receivedAt: observedAt,
      fileId: photo.file_id,
      ...(photo.file_unique_id ? { fileUniqueId: photo.file_unique_id } : {}),
      ...(photo.file_size !== undefined ? { fileSize: photo.file_size } : {}),
      ...(caption ? { caption } : {}),
    }
  }

  if (message.document?.file_id) {
    const item = message.document
    const fileId = item.file_id
    if (!fileId || fileId.length > 512 || (item.file_unique_id && item.file_unique_id.length > 128)) return null
    return {
      id: String(messageId) + ':document',
      messageId,
      kind: 'document',
      source: caption ? 'telegram_caption' : 'telegram_document',
      receivedAt: observedAt,
      fileId: fileId.slice(0, 512),
      ...(item.file_unique_id ? { fileUniqueId: item.file_unique_id } : {}),
      ...(item.mime_type ? { mimeType: item.mime_type.slice(0, 160) } : {}),
      ...(item.file_name ? { fileName: item.file_name.slice(0, 180) } : {}),
      ...(item.file_size !== undefined ? { fileSize: item.file_size } : {}),
      ...(caption ? { caption } : {}),
    }
  }

  if (message.voice?.file_id) {
    const item = message.voice
    const fileId = item.file_id
    if (!fileId || fileId.length > 512 || (item.file_unique_id && item.file_unique_id.length > 128)) return null
    return {
      id: String(messageId) + ':voice',
      messageId,
      kind: 'voice',
      source: 'telegram_voice',
      receivedAt: observedAt,
      fileId: fileId.slice(0, 512),
      ...(item.file_unique_id ? { fileUniqueId: item.file_unique_id } : {}),
      ...(item.mime_type ? { mimeType: item.mime_type.slice(0, 160) } : {}),
      ...(item.file_size !== undefined ? { fileSize: item.file_size } : {}),
    }
  }

  if (message.location) {
    const latitude = message.location.latitude
    const longitude = message.location.longitude
    if (typeof latitude === 'number' && typeof longitude === 'number' &&
      Number.isFinite(latitude) && Number.isFinite(longitude) &&
      latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180) {
      return {
        id: String(messageId) + ':location',
        messageId,
        kind: 'location',
        source: 'telegram_location',
        receivedAt: observedAt,
        latitude,
        longitude,
        ...(text ? { text } : {}),
      }
    }
    return null
  }

  if (text) {
    return { id: String(messageId) + ':text', messageId, kind: 'text', source: 'telegram_text', receivedAt: observedAt, text }
  }
  return null
}
