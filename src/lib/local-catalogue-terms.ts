/**
 * Search-time product vocabulary used by Mudaala's Uganda catalogue.
 *
 * These terms are migrated from the legacy search concept list. They retain
 * existing search behaviour, but are deliberately marked as LEGACY_UNREVIEWED:
 * this file is not a claim that every spelling or local-language form has been
 * reviewed by native speakers or merchants.
 *
 * New community vocabulary should carry its language tag, merchant/native
 * reviewer evidence and review date before it is treated as validated.
 */

export type CatalogueTermReviewStatus =
  | 'LEGACY_UNREVIEWED'
  | 'MERCHANT_REVIEWED'
  | 'NATIVE_REVIEWED'

export interface CatalogueSearchConcept {
  id: string
  terms: readonly string[]
  categories: readonly string[]
  /** BCP-47 tags; use "und" when the language has not been confirmed. */
  languageTags: readonly string[]
  provenance: 'legacy-search-concepts' | 'merchant-submission' | 'native-review'
  reviewStatus: CatalogueTermReviewStatus
}

const LEGACY_LANGUAGE_TAGS = ['und'] as const

function legacy(
  id: string,
  terms: string[],
  categories: string[],
): CatalogueSearchConcept {
  return {
    id,
    terms,
    categories,
    languageTags: LEGACY_LANGUAGE_TAGS,
    provenance: 'legacy-search-concepts',
    reviewStatus: 'LEGACY_UNREVIEWED',
  }
}

/**
 * Keep exact existing terms during extraction. Search semantics remain the
 * same; this catalogue adds ownership, provenance and an explicit review gate.
 */
export const CATALOGUE_SEARCH_CONCEPTS: readonly CatalogueSearchConcept[] = [
  legacy('beauty-fragrance', ['perfume', 'perfum', 'perfumes', 'fragrance', 'fragrances', 'cologne', 'colone', 'colognes', 'body spray', 'body sprays', 'aftershave', 'aftershaves', 'scent', 'scents'], ['beauty-personal-care']),
  legacy('beauty-products', ['beauty', 'beauty personal care', 'beauty essentials', 'personal care essentials', 'cosmetic', 'cosmetics', 'makeup', 'make up', 'lipstick', 'skincare', 'skin care', 'lotion', 'deodorant', 'shampoo', 'conditioner', 'hair oil', 'wig', 'wigs'], ['beauty-personal-care']),
  legacy('phones', ['essimu', 'phone', 'phones', 'mobile', 'mobiles', 'smartphone', 'smartphones', 'iphone', 'iphones', 'samsung', 'tecno', 'itel', 'infinix', 'android'], ['electronics']),
  legacy('electronics-accessories', ['charger', 'chargers', 'earphone', 'earphones', 'headphone', 'headphones', 'laptop', 'laptops', 'television', 'tv', 'radio', 'solar panel', 'solar panels'], ['electronics']),
  legacy('footwear', ['engatto', 'shoe', 'shoes', 'sneaker', 'sneakers', 'trainer', 'trainers', 'sandal', 'sandals', 'slipper', 'slippers', 'boot', 'boots', 'heel', 'heels'], ['textiles-clothing']),
  legacy('clothing', ['clothes', 'clothing', 'shirt', 'shirts', 'trousers', 'jeans', 'dress', 'dresses', 'skirt', 'skirts', 'jacket', 'jackets', 'tshirt', 't shirts', 'second hand', 'used clothes'], ['textiles-clothing']),
  legacy('household-goods', ['household essentials', 'home essentials', 'blanket', 'blankets', 'duvet', 'duvets', 'bedsheet', 'bedsheets', 'bed sheet', 'bed sheets', 'pillow', 'pillows', 'mattress', 'mattresses', 'sofa', 'sofas', 'furniture'], ['home-kitchen', 'home-decor']),
  legacy('home-decor', ['home decor', 'home décor', 'decor', 'decoration', 'decorations', 'interior decor', 'interior decoration', 'curtain', 'curtains', 'rug', 'rugs', 'carpet', 'carpets', 'cushion', 'cushions', 'vase', 'vases', 'wall art', 'decorative pieces', 'ornament', 'ornaments', 'centerpiece', 'centerpieces', 'boho decor', 'macrame', 'macramé'], ['home-decor']),
  legacy('arts-and-crafts', ['art', 'arts', 'craft', 'crafts', 'handmade', 'handmade gifts', 'handcrafted', 'beadwork', 'beaded', 'crochet', 'knitting', 'woven crafts', 'woven basket', 'woven baskets', 'pottery', 'ceramics', 'sculpture', 'sculptures', 'painting', 'paintings', 'craft supplies', 'artwork', 'artworks'], ['arts-crafts']),
  legacy('cookware', ['cooker', 'cookers', 'saucepan', 'saucepans', 'pot', 'pots', 'pan', 'pans', 'plate', 'plates', 'cup', 'cups', 'kettle', 'kettles', 'gas cylinder', 'gas cylinders'], ['home-kitchen']),
  legacy('fresh-produce', ['amatooke', 'matooke', 'matoke', 'banana', 'bananas', 'cassava', 'sweet potato', 'sweet potatoes', 'tomato', 'tomatoes', 'onion', 'onions', 'vegetable', 'vegetables', 'maize', 'beans', 'eggs'], ['farm-produce']),
  legacy('groceries', ['food essentials', 'grocery essentials', 'rice', 'flour', 'sugar', 'cooking oil', 'salt', 'bread', 'milk', 'posho', 'wheat flour', 'tea', 'coffee', 'spice', 'spices', 'groceries', 'food', 'maize meal', 'maize flour', 'cornmeal', 'ugali', 'fresh milk', 'sour milk', 'yogurt', 'yoghurt', 'juice', 'bottled water', 'water', 'soda', 'soft drinks'], ['food-groceries']),
  legacy('building-materials', ['cement', 'timber', 'steel', 'iron sheets', 'roofing', 'nail', 'nails', 'paint', 'tiles', 'brick', 'bricks', 'plumbing'], ['hardware-building']),
  legacy('recycling', ['copper', 'brass', 'aluminium', 'aluminum', 'scrap metal', 'plastic bottles', 'cartons', 'recyclables'], ['scrap-recyclables']),
  legacy('cooking-fuel', ['charcoal', 'charcol', 'firewood', 'briquettes', 'cooking fuel'], ['other']),
  legacy('dodo', ['dodo', 'amaranth', 'amaranth greens', 'african spinach'], ['farm-produce']),
  legacy('nakati', ['nakati', 'african nightshade', 'nightshade greens'], ['farm-produce']),
  legacy('sukuma-wiki', ['sukuma wiki', 'collard greens', 'kale'], ['farm-produce']),
  legacy('groundnuts', ['groundnut', 'groundnuts', 'ground nut', 'ground nuts', 'peanut', 'peanuts', 'gnuts', 'g nuts'], ['farm-produce']),
  legacy('sesame', ['simsim', 'sesame', 'sesame seeds'], ['farm-produce']),
  legacy('potatoes', ['irish potato', 'irish potatoes', 'potato', 'potatoes'], ['farm-produce']),
]
