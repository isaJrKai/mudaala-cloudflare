import { describe, expect, test } from 'bun:test'
import { businessProfileSchema, containsMarketplaceEmoji, feedbackCreateSchema, reportActionSchema, reportCreateSchema } from './validation'
import { REPORT_REASONS } from './constants'
import { shouldSendFormalPolicyWarning } from './policy-violations'
import { moderateImageContent, moderateImageUrl, moderateImageUrlWithFallback, MAX_INLINE_MODERATION_BYTES } from './image-moderation'

describe('Mudaala marketplace content policy', () => {
  test('detects common emoji, including cake, flags and keycaps', () => {
    expect(containsMarketplaceEmoji('Annet cakes 🎂')).toBe(true)
    expect(containsMarketplaceEmoji('Fresh fruit 🇺🇬')).toBe(true)
    expect(containsMarketplaceEmoji('Special 1️⃣ offer')).toBe(true)
  })

  test('preserves ordinary business-name punctuation and local wording', () => {
    expect(containsMarketplaceEmoji("Annet Cakes & Bakery")).toBe(false)
    expect(containsMarketplaceEmoji("O'Neil Cakes - Kampala")).toBe(false)
    expect(containsMarketplaceEmoji('Kampala Furniture & Interiors')).toBe(false)
  })

  test('rejects emoji in a business name with a clear correction message', () => {
    const result = businessProfileSchema.safeParse({
      businessName: 'Annet cakes 🎂',
      photoUrl: null,
      category: null,
      description: null,
      county: 'Kampala',
      area: null,
      phone: '0772345678',
      whatsapp: null,
      hours: null,
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues.some((issue) => issue.path.includes('businessName') && issue.message.includes('Remove emojis'))).toBe(true)
    }
  })

  test('accepts the same shop name once only the emoji is removed', () => {
    const result = businessProfileSchema.safeParse({
      businessName: 'Annet cakes',
      photoUrl: null,
      category: null,
      description: null,
      county: 'Kampala',
      area: null,
      phone: '0772345678',
      whatsapp: null,
      hours: null,
    })
    expect(result.success).toBe(true)
  })
})


describe('Mudaala safety report reasons', () => {
  test('includes specific report categories for image and user-safety abuse', () => {
    expect(REPORT_REASONS).toContain('NUDITY_OR_SEXUAL_CONTENT')
    expect(REPORT_REASONS).toContain('HARASSMENT_OR_HATE')
    expect(REPORT_REASONS).toContain('PERSONAL_INFORMATION')
    expect(REPORT_REASONS).toContain('SPAM_OR_IMPERSONATION')
  })

  test('accepts a report for nudity or sexual content at the API validation boundary', () => {
    expect(reportCreateSchema.safeParse({
      targetType: 'LISTING',
      targetId: 'listing-example',
      reason: 'NUDITY_OR_SEXUAL_CONTENT',
      details: 'Explicit image in listing photos',
    }).success).toBe(true)
  })
})


describe('Mudaala confirmed violation warning threshold', () => {
  test('does not warn for the first three confirmed violations and warns on the fourth', () => {
    expect(shouldSendFormalPolicyWarning(1)).toBe(false)
    expect(shouldSendFormalPolicyWarning(2)).toBe(false)
    expect(shouldSendFormalPolicyWarning(3)).toBe(false)
    expect(shouldSendFormalPolicyWarning(4)).toBe(true)
    expect(shouldSendFormalPolicyWarning(5)).toBe(true)
    expect(shouldSendFormalPolicyWarning(3.5)).toBe(false)
  })
})

describe('Mudaala bug report and feedback validation', () => {
  const validFeedback = {
    category: 'BUG',
    title: 'Photo upload is stuck',
    description: 'The upload spinner keeps running and the listing is never saved.',
    pagePath: '/#/publish',
    contact: 'help@example.com',
  }

  test('accepts a complete feedback report with a safe local pathname', () => {
    expect(feedbackCreateSchema.safeParse(validFeedback).success).toBe(true)
  })

  test('rejects short descriptions and external or protocol-relative page URLs', () => {
    expect(feedbackCreateSchema.safeParse({ ...validFeedback, description: 'It broke' }).success).toBe(false)
    expect(feedbackCreateSchema.safeParse({ ...validFeedback, pagePath: 'https://evil.example/' }).success).toBe(false)
    expect(feedbackCreateSchema.safeParse({ ...validFeedback, pagePath: '//evil.example/' }).success).toBe(false)
  })


  test('requires a selected policy category for a confirmed violation', () => {
    expect(reportActionSchema.safeParse({ action: 'CONFIRM_VIOLATION' }).success).toBe(false)
    expect(reportActionSchema.safeParse({ action: 'CONFIRM_VIOLATION', policyCategory: 'NUDITY_OR_SEXUAL_CONTENT' }).success).toBe(true)
    expect(reportActionSchema.safeParse({ action: 'REVERSE_VIOLATION' }).success).toBe(true)
  })

  test('rejects oversized feedback payloads', () => {
    expect(feedbackCreateSchema.safeParse({ ...validFeedback, description: 'x'.repeat(3001) }).success).toBe(false)
  })
})


describe('Mudaala image safety moderation', () => {
  const sampleImage = new Uint8Array([0xff, 0xd8, 0xff, 0x00])

  test('sends a base64 image to the moderation endpoint and allows a clear image', async () => {
    let sentBody
    const fetchImpl = async (url, init) => {
      expect(url).toBe('https://api.openai.com/v1/moderations')
      expect(init.headers.authorization).toBe('Bearer test-moderation-key')
      sentBody = JSON.parse(init.body)
      return new Response(JSON.stringify({ results: [{ categories: { sexual: false, 'sexual/minors': false } }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }
    const result = await moderateImageContent(sampleImage, 'jpg', { apiKey: 'test-moderation-key', fetchImpl })
    expect(result.status).toBe('safe')
    expect(sentBody.model).toBe('omni-moderation-latest')
    expect(sentBody.input[0].image_url.url).toBe('data:image/jpeg;base64,/9j/AA==')
  })

  test('captures only safe structured diagnostics when remote image moderation returns HTTP 400', async () => {
    let sentBody
    const fetchImpl = async (url, init) => {
      expect(url).toBe('https://api.openai.com/v1/moderations')
      expect(init.headers.authorization).toBe('Bearer test-moderation-key')
      sentBody = JSON.parse(init.body)
      return new Response(JSON.stringify({
        error: {
          message: 'The supplied image URL could not be processed',
          type: 'invalid_request_error',
          code: 'invalid_image_url',
          param: 'input',
        },
      }), {
        status: 400,
        headers: { 'content-type': 'application/json', 'x-request-id': 'req_mudaala_test_123' },
      })
    }
    const result = await moderateImageUrl(
      'https://mudaala.store/api/moderation-image/opaque-short-lived-token',
      { apiKey: 'test-moderation-key', fetchImpl },
    )
    expect(sentBody.model).toBe('omni-moderation-latest')
    expect(sentBody.input[0].image_url.url).toContain('/api/moderation-image/')
    expect(result).toEqual({
      status: 'unavailable',
      providerStatus: 400,
      providerErrorCode: 'invalid_image_url',
      providerErrorType: 'invalid_request_error',
      providerErrorParam: 'input',
      providerRequestId: 'req_mudaala_test_123',
    })
    expect(JSON.stringify(result)).not.toContain('opaque-short-lived-token')
    expect(JSON.stringify(result)).not.toContain('could not be processed')
  })

  test('retries a small image inline only when the provider rejects the proxy URL', async () => {
    const requests = []
    const fetchImpl = async (url, init) => {
      const body = JSON.parse(init.body)
      requests.push(body.input[0].image_url.url)
      if (requests.length === 1) {
        return new Response(JSON.stringify({
          error: { type: 'invalid_request_error', code: 'invalid_image_url', param: 'input' },
        }), { status: 400, headers: { 'content-type': 'application/json' } })
      }
      return new Response(JSON.stringify({
        results: [{ categories: { sexual: false, 'sexual/minors': false } }],
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }

    const result = await moderateImageUrlWithFallback(
      'https://mudaala.store/api/moderation-image/signed-token',
      sampleImage,
      'jpg',
      { apiKey: 'test-moderation-key', fetchImpl },
    )

    expect(result).toEqual({ status: 'safe' })
    expect(requests).toHaveLength(2)
    expect(requests[0]).toBe('https://mudaala.store/api/moderation-image/signed-token')
    expect(requests[1]).toBe('data:image/jpeg;base64,/9j/AA==')
  })

  test('does not inline large images or retry unrelated provider errors', async () => {
    let calls = 0
    const fetchImpl = async () => {
      calls += 1
      return new Response(JSON.stringify({
        error: { type: 'invalid_request_error', code: 'invalid_image_url', param: 'input' },
      }), { status: 400, headers: { 'content-type': 'application/json' } })
    }

    const large = new Uint8Array(MAX_INLINE_MODERATION_BYTES + 1)
    const result = await moderateImageUrlWithFallback(
      'https://mudaala.store/api/moderation-image/signed-token',
      large,
      'jpg',
      { apiKey: 'test-moderation-key', fetchImpl },
    )

    expect(result.status).toBe('unavailable')
    expect(calls).toBe(1)

    const providerDown = await moderateImageUrlWithFallback(
      'https://mudaala.store/api/moderation-image/signed-token',
      sampleImage,
      'jpg',
      {
        apiKey: 'test-moderation-key',
        fetchImpl: async () => {
          calls += 1
          return new Response('temporarily unavailable', { status: 503 })
        },
      },
    )
    expect(providerDown.status).toBe('unavailable')
    expect(calls).toBe(2)
  })

  test('blocks images classified as explicit sexual content', async () => {
    const fetchImpl = async () => new Response(JSON.stringify({
      results: [{ categories: { sexual: true, 'sexual/minors': false } }],
    }), { status: 200, headers: { 'content-type': 'application/json' } })
    const result = await moderateImageContent(sampleImage, 'jpg', { apiKey: 'test-moderation-key', fetchImpl })
    expect(result).toEqual({ status: 'blocked', category: 'sexual' })
  })

  test('fails closed when the provider is unavailable or returns an invalid result', async () => {
    const unavailable = await moderateImageContent(sampleImage, 'jpg', {
      apiKey: 'test-moderation-key',
      fetchImpl: async () => new Response('unavailable', { status: 503 }),
    })
    const invalid = await moderateImageContent(sampleImage, 'jpg', {
      apiKey: 'test-moderation-key',
      fetchImpl: async () => new Response(JSON.stringify({ results: [{}] }), { status: 200 }),
    })
    const missingMinorCategory = await moderateImageContent(sampleImage, 'jpg', {
      apiKey: 'test-moderation-key',
      fetchImpl: async () => new Response(JSON.stringify({ results: [{ categories: { sexual: false } }] }), { status: 200 }),
    })
    expect(unavailable.status).toBe('unavailable')
    expect(invalid.status).toBe('unavailable')
    expect(missingMinorCategory.status).toBe('unavailable')
  })

  test('does not silently clear production uploads when provider credentials are missing', async () => {
    const result = await moderateImageContent(sampleImage, 'jpg', { apiKey: '' })
    expect(result.status).toBe('not_configured')
  })
})
