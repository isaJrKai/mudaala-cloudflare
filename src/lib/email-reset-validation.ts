import { z } from 'zod'

/** Validate the one-time code before attempting an email password reset. */
export const emailPasswordResetVerificationSchema = z.object({
  email: z.string().trim().email().max(254),
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code'),
  newPassword: z.string().min(8).max(100),
})
