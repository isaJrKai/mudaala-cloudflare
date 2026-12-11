/**
 * Deterministic, explainable merchant recommendations.
 *
 * This module deliberately accepts a server-built snapshot rather than querying
 * the database itself. That keeps the decision rules unit-testable and prevents
 * client-supplied shop facts from influencing recommendations.
 */
export type MerchantGrowthSnapshot = {
  shopExists: boolean
  shopId: string
  retailStorefrontEnabled?: boolean
  supplierCatalogueCount?: number
  hasActiveWholesaleProgramme?: boolean
  activeProducts: Array<{ id: string; title: string; photoCount: number; searchableText?: string }>
  profile: {
    photoUrl: string | null
    description: string | null
    area: string | null
    hours: string | null
    whatsapp: string | null
    shopCode: string | null
  } | null
  posterGeneratedAt: Date | null
  posterSharedAt: Date | null
  posterShareInitiatedAt: Date | null
  latestPhotoAddedAt: Date | null
  latestPhotoListingId: string | null
  latestPhotoListingTitle: string | null
  productPhotosShareInitiatedAt: Date | null
  unmetSearchTerms?: Array<{ term: string; searches: number; zeroResultSearches: number }>
}

export type GrowthRecommendation = {
  key: string
  type: 'GROWTH_ADD_FIRST_PRODUCT' | 'GROWTH_ADD_PRODUCT_PHOTOS' | 'GROWTH_COMPLETE_PROFILE' | 'GROWTH_CREATE_POSTER' | 'GROWTH_SHARE_POSTER' | 'GROWTH_ADD_PRODUCT' | 'GROWTH_SHARE_PRODUCT_PHOTOS' | 'GROWTH_ADD_SUPPLIER_PRODUCT' | 'GROWTH_SETUP_SUPPLIER_PROGRAMME' | 'GROWTH_MEET_SEARCH_DEMAND'
  title: string
  body: string
  actionLabel: string
  actionUrl: string
  priority: 'NORMAL' | 'HIGH'
  reason: string
}

const posterDestination = (shopId: string) => `/#/shop/${encodeURIComponent(shopId)}`

/** Return all currently eligible actions in priority order. */
export function recommendMerchantActions(snapshot: MerchantGrowthSnapshot): GrowthRecommendation[] {
  if (!snapshot.shopExists || !snapshot.profile) return []

  const recommendations: GrowthRecommendation[] = []
  const profile = snapshot.profile

  // Supplier-only businesses deliberately have no consumer-facing storefront.
  // Their next steps belong to the retailer partnership workflow, not Browse.
  if (snapshot.retailStorefrontEnabled === false) {
    if ((snapshot.supplierCatalogueCount ?? 0) === 0) {
      recommendations.push({
        key: 'add-first-supplier-product',
        type: 'GROWTH_ADD_SUPPLIER_PRODUCT',
        title: 'Add the first product you supply',
        body: 'Create a private supplier catalogue item so eligible retailers can understand what you supply.',
        actionLabel: 'Add supplier product',
        actionUrl: '/#/partnerships',
        priority: 'HIGH',
        reason: 'SUPPLIER_CATALOGUE_EMPTY',
      })
    } else if (!snapshot.hasActiveWholesaleProgramme) {
      recommendations.push({
        key: 'set-up-supplier-programme',
        type: 'GROWTH_SETUP_SUPPLIER_PROGRAMME',
        title: 'Make your supply offer available to retailers',
        body: 'Review your supplier catalogue and complete the terms retailers need before applying.',
        actionLabel: 'Review supply offer',
        actionUrl: '/#/partnerships',
        priority: 'NORMAL',
        reason: 'SUPPLIER_PROGRAMME_NOT_ACTIVE',
      })
    }
  } else if (snapshot.activeProducts.length === 0) {
    recommendations.push({
      key: 'add-first-product',
      type: 'GROWTH_ADD_FIRST_PRODUCT',
      title: 'Give customers something to discover',
      body: 'Your shop is ready. Add your first product with a clear photo and price.',
      actionLabel: 'Add your first product',
      actionUrl: '/#/publish',
      priority: 'HIGH',
      reason: 'NO_ACTIVE_PRODUCTS',
    })
  } else {
    const withoutPhotos = snapshot.activeProducts.find((product) => product.photoCount === 0)
    if (withoutPhotos) {
      recommendations.push({
        key: `add-photos:${withoutPhotos.id}`,
        type: 'GROWTH_ADD_PRODUCT_PHOTOS',
        title: 'Show customers what you sell',
        body: `Add a photo to “${withoutPhotos.title}” so customers can see it before contacting you.`,
        actionLabel: 'Add product photos',
        actionUrl: `/#/edit/${encodeURIComponent(withoutPhotos.id)}`,
        priority: 'HIGH',
        reason: 'ACTIVE_PRODUCT_WITHOUT_PHOTO',
      })
    }
  }

  // Turn repeated zero-result shop searches into a concrete, evidence-backed action.
  // Empty catalogues and products without photos still take precedence above.
  if (snapshot.retailStorefrontEnabled !== false) {
    const unmetDemand = (snapshot.unmetSearchTerms ?? []).find((item) => {
      const term = item.term.trim().toLocaleLowerCase()
      if (!term || item.searches < 2 || item.zeroResultSearches < 2) return false
      return !snapshot.activeProducts.some((product) => (product.searchableText ?? product.title).toLocaleLowerCase().includes(term))
    })
    if (unmetDemand) {
      recommendations.push({
        key: `meet-search-demand:${unmetDemand.term}`,
        type: 'GROWTH_MEET_SEARCH_DEMAND',
        title: `Buyers are looking for ${unmetDemand.term}`,
        body: `${unmetDemand.searches} shop searches included "${unmetDemand.term}", and ${unmetDemand.zeroResultSearches} returned no matching products. Add it if you stock it.`,
        actionLabel: 'Add matching product',
        actionUrl: '/#/publish',
        priority: 'HIGH',
        reason: 'REPEATED_ZERO_RESULT_SHOP_SEARCH',
      })
    }
  }

  const missingProfileDetails = [
    !profile.photoUrl,
    !profile.description?.trim(),
    !profile.area?.trim(),
    !profile.hours?.trim(),
    !profile.whatsapp?.trim(),
  ].filter(Boolean).length

  if (missingProfileDetails > 0) {
    recommendations.push({
      key: 'complete-shop-profile',
      type: 'GROWTH_COMPLETE_PROFILE',
      title: 'Make your shop easier to trust',
      body: `Complete ${missingProfileDetails} missing shop detail${missingProfileDetails === 1 ? '' : 's'} so customers know who you are and how to reach you.`,
      actionLabel: 'Complete my shop',
      actionUrl: '/#/account',
      priority: 'NORMAL',
      reason: 'SHOP_PROFILE_INCOMPLETE',
    })
  }

  if (snapshot.retailStorefrontEnabled !== false && snapshot.latestPhotoAddedAt && snapshot.latestPhotoListingId && snapshot.latestPhotoListingTitle) {
    const recentShareAttempt = snapshot.productPhotosShareInitiatedAt && snapshot.productPhotosShareInitiatedAt >= snapshot.latestPhotoAddedAt
      ? Date.now() - snapshot.productPhotosShareInitiatedAt.getTime() < 24 * 60 * 60_000
      : false
    if (!recentShareAttempt) {
      recommendations.push({
        key: `share-product-photos:${snapshot.latestPhotoListingId}`,
        type: 'GROWTH_SHARE_PRODUCT_PHOTOS',
        title: 'Let customers see your new photos',
        body: `You added photos to “${snapshot.latestPhotoListingTitle}”. Share the product so customers can discover it.`,
        actionLabel: 'Share product photos',
        actionUrl: `/#/listing/${encodeURIComponent(snapshot.latestPhotoListingId)}`,
        priority: 'NORMAL',
        reason: 'PRODUCT_PHOTOS_ADDED_NOT_SHARED',
      })
    }
  }

  if (snapshot.retailStorefrontEnabled !== false && !snapshot.posterGeneratedAt) {
    recommendations.push({
      key: 'create-shop-poster',
      type: 'GROWTH_CREATE_POSTER',
      title: 'Put your shop on the map',
      body: 'Create your Mudaala shop poster with its QR code, ready to share or print.',
      actionLabel: 'Create shop poster',
      actionUrl: posterDestination(snapshot.shopId),
      priority: 'NORMAL',
      reason: 'POSTER_NOT_GENERATED',
    })
  } else if (snapshot.retailStorefrontEnabled !== false && snapshot.posterGeneratedAt && !snapshot.posterSharedAt) {
    const shareAttemptIsRecent = snapshot.posterShareInitiatedAt && snapshot.posterShareInitiatedAt >= snapshot.posterGeneratedAt
      ? Date.now() - snapshot.posterShareInitiatedAt.getTime() < 24 * 60 * 60_000
      : false
    if (!shareAttemptIsRecent) {
      recommendations.push({
        key: 'share-shop-poster',
        type: 'GROWTH_SHARE_POSTER',
        title: 'Help customers find your shop',
        body: 'Your shop poster is ready. Share it on WhatsApp or print it where customers can see it.',
        actionLabel: 'Share shop poster',
        actionUrl: posterDestination(snapshot.shopId),
        priority: 'NORMAL',
        reason: 'POSTER_NOT_SHARED',
      })
    }
  }

  if (snapshot.retailStorefrontEnabled !== false && snapshot.activeProducts.length > 0 && snapshot.activeProducts.length < 3) {
    recommendations.push({
      key: 'add-another-product',
      type: 'GROWTH_ADD_PRODUCT',
      title: 'Give customers more choice',
      body: 'Add another product to make your shop more useful to people browsing nearby.',
      actionLabel: 'Add another product',
      actionUrl: '/#/publish',
      priority: 'NORMAL',
      reason: 'SMALL_PRODUCT_CATALOGUE',
    })
  }

  return recommendations
}

/** Return the single highest-priority useful action for the dashboard. */
export function recommendNextMerchantAction(snapshot: MerchantGrowthSnapshot): GrowthRecommendation | null {
  return recommendMerchantActions(snapshot)[0] ?? null
}


/** Product-post re-engagement milestones; returns the highest elapsed stage. */
export function productPostGapStage(daysSinceLastPost: number): 3 | 5 | 7 | null {
  if (!Number.isFinite(daysSinceLastPost) || daysSinceLastPost < 3) return null
  if (daysSinceLastPost >= 7) return 7
  if (daysSinceLastPost >= 5) return 5
  return 3
}
