export interface ShopChecklist {
  photo: boolean
  description: boolean
  area: boolean
  hours: boolean
  whatsapp: boolean
  notifications: boolean
}
export type ShopProfileChecklistFields = {
  photoUrl?: string | null
  description?: string | null
  area?: string | null
  hours?: string | null
  whatsapp?: string | null
} | null

/** Shop readiness includes at least one registered seller device subscription. */
export function shopChecklistFor(profile: ShopProfileChecklistFields, notificationReady = false): ShopChecklist {
  return {
    photo: Boolean(profile?.photoUrl),
    description: Boolean(profile?.description && profile.description.trim().length > 0),
    area: Boolean(profile?.area && profile.area.trim().length > 0),
    hours: Boolean(profile?.hours && profile.hours.trim().length > 0),
    whatsapp: Boolean(profile?.whatsapp && profile.whatsapp.trim().length > 0),
    notifications: notificationReady,
  }
}
export function shopChecklistComplete(checklist: ShopChecklist): boolean {
  return Object.values(checklist).every(Boolean)
}

/** Public shop payload omits private seller-device readiness. */
export type ShopPublicChecklist = Omit<ShopChecklist, 'notifications'>

export function shopProfileChecklistFor(profile: ShopProfileChecklistFields): ShopPublicChecklist {
  const checklist = shopChecklistFor(profile, false)
  return {
    photo: checklist.photo,
    description: checklist.description,
    area: checklist.area,
    hours: checklist.hours,
    whatsapp: checklist.whatsapp,
  }
}

export function shopProfileChecklistComplete(checklist: ShopPublicChecklist): boolean {
  return Object.values(checklist).every(Boolean)
}

/** The gate applies only after a retail shop profile exists, never to ordinary accounts or supplier-only workspaces. */
export function shopNotificationGateRequired(
  profileExists: boolean,
  supplierOnly: boolean,
  notificationAcknowledged: boolean,
): boolean {
  return profileExists && !supplierOnly && !notificationAcknowledged
}
