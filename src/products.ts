import * as cheerio from 'cheerio'
import fs from 'fs'
import puppeteer from 'puppeteer'
import {
  USE_MOCKS,
  EXPORT_LIVE_SCRAPING_FOR_MOCKS,
  ASIN_REGEX,
  ALM_STOREFRONTS,
  AmazonStorefront,
  buildProductUrl,
  detectStorefrontFromUrl,
  getAlmStorefrontConfig,
  getAmazonDomain,
  normalizeStorefront,
} from './config.js'
import { createBrowserAndPage, getTimestamp, throwIfNotLoggedIn } from './utils.js'

const __dirname = new URL('.', import.meta.url).pathname

// ##################################
// Product Details
// ##################################

interface ProductDetails {
  data: {
    asin: string
    storefront: AmazonStorefront
    title: string
    price: string
    inStock: boolean
    availability?: string
    canUseSubscribeAndSave: boolean
    department?: string
    breadcrumbs?: string[]
    description: {
      overview?: string
      features?: string
      facts?: string
      brandSnapshot?: string
    }
    reviews: {
      averageRating?: string
      reviewsCount?: string
    }
    mainImageUrl?: string
  }
  mainImageBase64?: string
}

export async function getProductDetails(asin: string, storefront?: AmazonStorefront): Promise<ProductDetails> {
  if (!asin || !ASIN_REGEX.test(asin)) {
    throw new Error('Invalid ASIN provided. ASIN must be a 10-character uppercase alphanumeric string.')
  }
  const resolvedStorefront = normalizeStorefront(storefront)

  let html: string
  if (USE_MOCKS) {
    console.error('[INFO][get-product-details] Fetching product details from mocks')
    const mockPath = `${__dirname}/../mocks/getProductDetails.html`
    html = fs.readFileSync(mockPath, 'utf-8')
  } else {
    const domain = getAmazonDomain()
    const url = buildProductUrl(domain, asin, resolvedStorefront)
    console.error(`[INFO][get-product-details] Fetching product details from ${url}`)

    const { page, close } = await createBrowserAndPage()

    try {
      // Navigate to the product page (use domcontentloaded since Amazon keeps background telemetry requests open)
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })

      // Handle login if needed
      await throwIfNotLoggedIn(page)

      // Wait for the product page to load
      try {
        await page.waitForSelector('#productTitle', { timeout: 10000 })
      } catch (e) {
        throw new Error('[INFO][get-product-details] Could not find product title. The product may not exist or be accessible.')
      }

      if (EXPORT_LIVE_SCRAPING_FOR_MOCKS) {
        // Export the main product content to a mock file
        const timestamp = getTimestamp()
        const mockPath = `${__dirname}/../mocks/getProductDetails_${timestamp}.html`
        const productHtml = await page.content()
        fs.writeFileSync(mockPath, productHtml)
        console.error(`[INFO][get-product-details] Exported product page HTML to ${mockPath}`)
      }

      // Get the HTML content after JavaScript execution
      html = await page.content()
    } finally {
      await close()
    }
  }

  const $ = cheerio.load(html)
  return extractProductDetailsPageData($, asin, resolvedStorefront)
}

async function extractProductDetailsPageData(
  $: cheerio.CheerioAPI,
  asin: string,
  storefront: AmazonStorefront = 'default'
): Promise<ProductDetails> {
  // Extract product title
  const title = $('span#productTitle').text().trim()

  // Extract price information
  let price = ''
  let canUseSubscribeAndSave: ProductDetails['data']['canUseSubscribeAndSave'] = false

  // Check if it's a subscribe and save product
  const subscriptionPrice = $('#subscriptionPrice .a-price .a-offscreen').prop('innerText')?.trim()
  if (subscriptionPrice) {
    price = subscriptionPrice
    canUseSubscribeAndSave = true
  } else {
    // Use regular price
    price = $('.priceToPay').text().trim()
  }

  // Extract availability / stock status
  const availability =
    $('#availability').text().trim().replace(/\s+/g, ' ') ||
    $('#outOfStock').text().trim().replace(/\s+/g, ' ') ||
    undefined
  const hasOutOfStockSignal =
    $('#outOfStock').length > 0 || (availability ? OUT_OF_STOCK_REGEX.test(availability) : false)
  const hasAddToCartButton =
    $('#add-to-cart-button, #freshAddToCartButton, #alm-add-to-cart-button').length > 0
  const inStock = !hasOutOfStockSignal && (/\b(in stock|only \d+ left in stock)\b/i.test(availability || '') || hasAddToCartButton)

  // Extract description sections
  const description: ProductDetails['data']['description'] = {}

  const overview = $('#productOverview_feature_div').prop('innerText')?.trim()
  if (overview) description.overview = overview

  const features = $('#featurebullets_feature_div').prop('innerText')?.trim()
  if (features) description.features = features

  const facts = $('#productFactsDesktop_feature_div').prop('innerText')?.trim()
  if (facts) description.facts = facts

  const brandSnapshot = $('#brandSnapshot_feature_div').prop('innerText')?.trim()
  if (brandSnapshot) description.brandSnapshot = brandSnapshot

  // Extract reviews information
  const reviews: ProductDetails['data']['reviews'] = {}

  const averageRating = $('#averageCustomerReviews span.a-size-small.a-color-base').text().trim()
  if (averageRating) reviews.averageRating = averageRating

  const reviewsCountElement = $('#acrCustomerReviewLink span')
  const reviewsCount = reviewsCountElement.attr('aria-label')
  if (reviewsCount)
    reviews.reviewsCount = reviewsCount
      .replace(/\s+.*$/g, '')
      .replace(/,/g, '')
      .trim()

  // Extract category breadcrumbs and top-level department
  const breadcrumbs = $('#wayfinding-breadcrumbs_feature_div ul li a.a-link-normal')
    .map((_i, el) => $(el).text().trim())
    .get()
    .filter(Boolean)
  const department = breadcrumbs.length > 0 ? breadcrumbs[0] : undefined

  // Extract main product image
  const mainImageUrl = $('#main-image-container img.a-dynamic-image').attr('src')
  // Download the image and convert to base64
  let mainImageBase64: ProductDetails['mainImageBase64'] = undefined
  if (mainImageUrl) {
    if (USE_MOCKS) {
      console.error('[INFO][get-product-details] Downloading product main image from mocks')
      const mockPath = `${__dirname}/../mocks/getProductDetails_image_base64.txt`
      mainImageBase64 = fs.readFileSync(mockPath, 'utf-8')
    } else {
      // FIXME: This is not supported yet by Claude Desktop client!! Uncomment when they implement it
      // console.error(`[INFO][get-product-details] Downloading main image from ${mainImageUrl}`)
      // mainImageBase64 = await downloadImageAsBase64(mainImageUrl)
      // if (EXPORT_LIVE_SCRAPING_FOR_MOCKS) {
      //   const timestamp = getTimestamp()
      //   const mockPath = `${__dirname}/../mocks/getProductDetails_image_base64_${timestamp}.txt`
      //   fs.writeFileSync(mockPath, mainImageBase64)
      //   console.error(`[INFO][get-product-details] Exported main image base64 to ${mockPath}`)
      // }
    }
  }

  console.error(
    `[INFO][get-product-details] Extracted product: ASIN: ${asin}, ${title}, Department: ${department || 'N/A'}, Price: ${price}, Can use subscribe and save: ${canUseSubscribeAndSave}, Reviews: ${reviews.averageRating} (${reviews.reviewsCount} reviews), Main image URL: ${mainImageUrl}`
  )

  return {
    data: {
      asin,
      storefront,
      title,
      price,
      inStock,
      availability,
      canUseSubscribeAndSave,
      department,
      breadcrumbs: breadcrumbs.length > 0 ? breadcrumbs : undefined,
      description,
      reviews,
      mainImageUrl,
    },
    mainImageBase64,
  }
}

// ##################################
// Product Search
// ##################################

interface ProductSearchResult {
  asin: string
  storefront: AmazonStorefront
  title: string
  isSponsored: boolean
  brand?: string
  price?: string
  pricePerUnit?: string
  inStock: boolean
  availability?: string
  description?: {
    overview?: string
    features?: string
    facts?: string
    brandSnapshot?: string
  }
  reviews?: {
    averageRating?: string
    reviewCount?: string
  }
  imageUrl?: string
  isPrimeEligible: boolean
  deliveryInfo?: string
  productUrl?: string
}

export interface DepartmentRefinement {
  name: string
  nodeId?: string
}

export interface SearchProductsOptions {
  /** Amazon search alias (e.g. "electronics", "stripbooks") or friendly department name (e.g. "Books", "Home & Kitchen") */
  department?: string
  /** Numeric Amazon browse node ID (e.g. "172282") from availableDepartments, applied via rh=n:<nodeId> */
  departmentNodeId?: string
}

export interface ProductSearchResponse {
  storefront: AmazonStorefront
  activeDepartment?: string
  availableDepartments: DepartmentRefinement[]
  products: ProductSearchResult[]
}

const DEPARTMENT_ALIAS_REGEX = /^[a-z0-9-]+$/i
const DEPARTMENT_NODE_ID_REGEX = /^\d{1,20}$/
const OUT_OF_STOCK_REGEX =
  /\b(currently unavailable|temporarily out of stock|out of stock|unavailable for delivery|not available in your area)\b/i
const LOW_STOCK_REGEX = /\bonly \d+ left in stock(?:\s*-\s*order soon\.?)?/i

/** Maps common human-readable department names (lowercased) to Amazon search-alias (`i=`) values */
const DEPARTMENT_ALIAS_MAP: Record<string, string> = {
  all: 'aps',
  'all departments': 'aps',
  'amazon fresh': 'amazonfresh',
  appliances: 'appliances',
  'arts, crafts & sewing': 'arts-crafts',
  'arts and crafts': 'arts-crafts',
  automotive: 'automotive',
  baby: 'baby-products',
  'baby products': 'baby-products',
  beauty: 'beauty',
  'beauty & personal care': 'beauty',
  books: 'stripbooks',
  'cell phones & accessories': 'mobile',
  clothing: 'fashion',
  computers: 'computers',
  electronics: 'electronics',
  fashion: 'fashion',
  fresh: 'amazonfresh',
  'garden & outdoor': 'lawngarden',
  grocery: 'grocery',
  'grocery & gourmet food': 'grocery',
  'health & household': 'hpc',
  'health & personal care': 'hpc',
  'home & kitchen': 'kitchen',
  'industrial & scientific': 'industrial',
  kitchen: 'kitchen',
  'movies & tv': 'movies-tv',
  music: 'popular',
  'office products': 'office-products',
  'patio, lawn & garden': 'lawngarden',
  'pet supplies': 'pets',
  pets: 'pets',
  software: 'software',
  'sports & outdoors': 'sporting',
  'tools & home improvement': 'tools',
  tools: 'tools',
  'toys & games': 'toys-and-games',
  toys: 'toys-and-games',
  'video games': 'videogames',
  weis: 'weis',
  'weis markets': 'weis',
  'weis-markets': 'weis',
}

/** Resolve a friendly department name or raw Amazon search alias (`i=`) and validate its format. */
export function resolveDepartmentAlias(department: string): string {
  const normalized = department.trim().toLowerCase()
  if (!normalized) {
    throw new Error('Department cannot be empty.')
  }
  const mapped = DEPARTMENT_ALIAS_MAP[normalized]
  if (mapped) {
    return mapped
  }
  if (!DEPARTMENT_ALIAS_REGEX.test(normalized)) {
    throw new Error(
      `Invalid department "${department}". Use a common department name (e.g. "Books", "Electronics", "Home & Kitchen") or an Amazon search alias (alphanumeric and hyphens only, e.g. "stripbooks", "toys-and-games").`
    )
  }
  return normalized
}

/** Validate a numeric Amazon browse node ID used with `rh=n:<nodeId>`. */
export function validateDepartmentNodeId(nodeId: string): string {
  const trimmed = nodeId.trim()
  if (!DEPARTMENT_NODE_ID_REGEX.test(trimmed)) {
    throw new Error(`Invalid departmentNodeId "${nodeId}". Must be a numeric Amazon browse node ID (e.g. "172282").`)
  }
  return trimmed
}

/** Determine which Amazon storefront a search targets based on the department option. */
export function resolveSearchStorefront(options: SearchProductsOptions = {}): AmazonStorefront {
  if (options.department) {
    const alias = resolveDepartmentAlias(options.department)
    for (const [storefront, cfg] of Object.entries(ALM_STOREFRONTS)) {
      if (cfg.searchAlias === alias) {
        return storefront as AmazonStorefront
      }
    }
  }
  return 'default'
}

/** Build a validated Amazon search URL with optional department alias (`i`), ALM storefront params, and browse node (`rh=n:`). */
export function buildSearchUrl(domain: string, searchTerm: string, options: SearchProductsOptions = {}): string {
  const params = new URLSearchParams()
  params.set('k', searchTerm)
  if (options.department) {
    const alias = resolveDepartmentAlias(options.department)
    params.set('i', alias)
    // Lock ALM storefront searches (e.g., Amazon Fresh, Weis Markets) via fpw=alm&almBrandId=...
    const alm = getAlmStorefrontConfig(resolveSearchStorefront(options))
    if (alm) {
      params.set('fpw', 'alm')
      params.set('almBrandId', alm.almBrandId)
    }
  }
  if (options.departmentNodeId) {
    params.set('rh', `n:${validateDepartmentNodeId(options.departmentNodeId)}`)
  }
  return `https://www.${domain}/s?${params.toString()}`
}

export async function searchProducts(searchTerm: string, options: SearchProductsOptions = {}): Promise<ProductSearchResponse> {
  if (!searchTerm || searchTerm.trim().length === 0) {
    throw new Error('Search term is required and cannot be empty.')
  }

  // Validate department options upfront (even in mock mode)
  const storefront = resolveSearchStorefront(options)
  if (options.departmentNodeId) validateDepartmentNodeId(options.departmentNodeId)

  let html: string
  if (USE_MOCKS) {
    console.error('[INFO][search-products] Fetching search results from mocks')
    const mockPath = `${__dirname}/../mocks/searchProducts.html`
    html = fs.readFileSync(mockPath, 'utf-8')
  } else {
    const domain = getAmazonDomain()
    const url = buildSearchUrl(domain, searchTerm, options)
    console.error(`[INFO][search-products] Searching for products with term "${searchTerm}" from ${url}`)

    const { page, close } = await createBrowserAndPage()

    try {
      // Navigate to the search page (use domcontentloaded since Amazon keeps background telemetry requests open)
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })

      // Handle login if needed
      await throwIfNotLoggedIn(page)

      // Wait for search results to load
      try {
        await page.waitForSelector('.s-search-results', { timeout: 10000 })
      } catch (e) {
        throw new Error(
          '[INFO][search-products] Could not find search results container. The search may have failed or returned no results.'
        )
      }

      if (EXPORT_LIVE_SCRAPING_FOR_MOCKS) {
        // Export the search results content to a mock file
        const timestamp = getTimestamp()
        const searchResultsHtml = await page.$eval('.s-search-results', el => el.outerHTML)
        const mockFileName = `searchProducts_${timestamp}.html`
        const mockPath = `${__dirname}/../mocks/${mockFileName}`
        fs.writeFileSync(mockPath, searchResultsHtml)
        console.error(`[INFO][search-products] Exported search results HTML to ${mockPath}`)
      }

      // Get the HTML content after JavaScript execution
      html = await page.content()
    } finally {
      await close()
    }
  }

  const $ = cheerio.load(html)
  return extractSearchResultsPageData($, searchTerm, storefront)
}

function extractNodeIdFromHref(href?: string): string | undefined {
  if (!href) return undefined
  let decoded = href
  try {
    decoded = decodeURIComponent(href)
  } catch {
    // Keep original href if malformed percent-encoding
  }
  // Prefer the most specific (last) n:<digits> browse node in rh=...
  const rhMatches = [...decoded.matchAll(/(?:^|[?&,])(?:rh=[^&]*?)n:(\d+)/g)]
  if (rhMatches.length > 0) {
    return rhMatches[rhMatches.length - 1][1]
  }
  const nodeMatch = decoded.match(/[?&]node=(\d+)/)
  return nodeMatch ? nodeMatch[1] : undefined
}

function extractSearchPageDepartments($: cheerio.CheerioAPI): {
  activeDepartment?: string
  availableDepartments: DepartmentRefinement[]
} {
  const sidebarActive = $('#departments li span.a-text-bold').first().text().trim()
  const dropdownSelected = $('#searchDropdownBox option[selected]').first().text().trim()
  const activeDepartment = sidebarActive || dropdownSelected || undefined

  const availableDepartments: DepartmentRefinement[] = []
  const seen = new Set<string>()

  $('#departments ul li').each((_index, element) => {
    if (availableDepartments.length >= 25) return false

    const $li = $(element)
    const $link = $li.find('a').first()
    if ($link.length === 0) return

    const name = $link.text().trim().replace(/\s+/g, ' ')
    if (!name || /^(any department|clear|see more|see less)$/i.test(name)) return

    const key = name.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)

    const liId = $li.attr('id') || ''
    const liNodeMatch = liId.match(/^n\/(\d+)$/)
    const nodeId = (liNodeMatch ? liNodeMatch[1] : undefined) || extractNodeIdFromHref($link.attr('href'))

    availableDepartments.push(nodeId ? { name, nodeId } : { name })
  })

  return { activeDepartment, availableDepartments }
}

export function extractSearchResultsPageData(
  $: cheerio.CheerioAPI,
  searchTerm: string,
  storefront: AmazonStorefront = 'default'
): ProductSearchResponse {
  const { activeDepartment, availableDepartments } = extractSearchPageDepartments($)
  const searchResults: ProductSearchResult[] = []

  // Find the search results using the actual Amazon structure
  const $productItems = $('[role="listitem"]')

  if ($productItems.length === 0) {
    console.error('[INFO][search-products] No search results found')
    return { storefront, activeDepartment, availableDepartments, products: [] }
  }

  // Limit to first 20 items
  const limitedItems = $productItems.slice(0, 20)

  console.error(`[INFO][search-products] Found ${$productItems.length} products, processing first ${limitedItems.length}`)

  limitedItems.each((index, element) => {
    const $item = $(element)

    try {
      const productData = extractSearchResultSingleProductData($, $item, storefront)
      if (productData && productData.asin) {
        searchResults.push(productData)
        console.error(`[INFO][search-products] Extracted product ${index + 1}: ${productData.asin} - ${productData.title}`)
      }
    } catch (error) {
      console.error(`[INFO][search-products] Error extracting product ${index + 1}:`, error)
    }
  })

  console.error(
    `[INFO][search-products] Successfully extracted ${searchResults.length} products for search term "${searchTerm}" (storefront: ${storefront}, activeDepartment: ${activeDepartment || 'N/A'}, refinements: ${availableDepartments.length})`
  )
  return {
    storefront,
    activeDepartment,
    availableDepartments,
    products: searchResults,
  }
}

function extractCardAvailability(
  $: cheerio.CheerioAPI,
  $item: cheerio.Cheerio<any>,
  price?: string
): { inStock: boolean; availability?: string } {
  // Strip script/style tags so inline telemetry JSON never triggers false positives
  const cardText = $item.clone().find('script, style').remove().end().text().replace(/\s+/g, ' ').trim()

  const oosMatch = cardText.match(OUT_OF_STOCK_REGEX)
  if (oosMatch) {
    return { inStock: false, availability: oosMatch[0] }
  }

  const lowStockMatch = cardText.match(LOW_STOCK_REGEX)
  if (lowStockMatch) {
    return { inStock: true, availability: lowStockMatch[0] }
  }

  const hasCardAddToCart =
    $item.find('button[name="submit.addToCart"], input[name="submit.addToCart"], [data-action*="add-to-cart"]').length > 0 ||
    $item
      .find('button, span.a-button-text')
      .toArray()
      .some(el => /^add to cart$/i.test($(el).text().trim()))

  if (price || hasCardAddToCart) {
    return { inStock: true }
  }

  return { inStock: false, availability: 'No active price or offer' }
}

function detectCardStorefront($: cheerio.CheerioAPI, $item: cheerio.Cheerio<any>, fallback: AmazonStorefront): AmazonStorefront {
  let sawDefaultProductLink = false
  let detectedAlm: AmazonStorefront | null = null

  $item.find('a[href]').each((_i, el) => {
    const href = $(el).attr('href')
    const detected = detectStorefrontFromUrl(href)
    if (detected && detected !== 'default') {
      detectedAlm = detected
      return false
    }
    if (detected === 'default') {
      sawDefaultProductLink = true
    }
  })

  if (detectedAlm) return detectedAlm
  if (sawDefaultProductLink) return 'default'
  return fallback
}

function extractSearchResultSingleProductData(
  $: cheerio.CheerioAPI,
  $item: cheerio.Cheerio<any>,
  storefront: AmazonStorefront = 'default'
): ProductSearchResult | null {
  // Extract ASIN
  const asin = $item.attr('data-asin')
  if (!asin) {
    return null
  }

  // Extract title and check if sponsored
  const titleElement = $item.find('h2[aria-label]')
  const fullTitle = titleElement.attr('aria-label') || ''
  const isSponsored = fullTitle.startsWith('Sponsored Ad – ')
  const title = isSponsored ? fullTitle.replace('Sponsored Ad – ', '') : fullTitle

  // Extract brand
  const brand = $item.find('h2.a-size-mini span.a-size-base-plus.a-color-base').text().trim() || undefined

  // Extract price information
  const price = $item.find('span.a-price[data-a-size="xl"] > span.a-offscreen').text().trim() || undefined

  // Extract price per unit (more complex selector)
  let pricePerUnit: string | undefined
  const pricePerUnitElement = $item.find('span.a-price[data-a-size="b"][data-a-color="secondary"] > span.a-offscreen')
  if (pricePerUnitElement.length > 0) {
    const parentText = pricePerUnitElement.parent().parent().text().trim()
    pricePerUnit = parentText || undefined
  }

  // Extract reviews
  const reviews: ProductSearchResult['reviews'] = {}

  const ratingElement = $item.find('i.a-icon-star-mini span.a-icon-alt')
  const ratingText = ratingElement.text().trim()
  if (ratingText) {
    reviews.averageRating = ratingText
  }

  const reviewCountElement = $item.find('a[aria-label*="ratings"] span.a-size-small')
  const reviewCount = reviewCountElement.text().trim()
  if (reviewCount) {
    reviews.reviewCount = reviewCount
  }

  // Extract image URL
  const imageUrl = $item.find('img.s-image').attr('src') || undefined

  // Check Prime eligibility
  const isPrimeEligible = $item.find('i.a-icon-prime').length > 0

  // Extract delivery information
  const deliveryInfo = $item.find('div.udm-primary-delivery-message').text().trim() || undefined

  // Detect stock/availability status (catches out-of-stock cards that still show a shelf/reference price)
  const { inStock, availability } = extractCardAvailability($, $item, price)

  // Detect per-card storefront from its actual product link (catches mixed Fresh/Weis/Grocery cards and fallbacks)
  const itemStorefront = detectCardStorefront($, $item, storefront)

  // Extract product URL (preserving the detected per-card storefront params)
  const domain = getAmazonDomain()
  const productUrl = ASIN_REGEX.test(asin)
    ? buildProductUrl(domain, asin, itemStorefront)
    : `https://www.${domain}/-/en/gp/product/${asin}`

  return {
    asin,
    storefront: itemStorefront,
    title,
    isSponsored,
    brand,
    price,
    pricePerUnit,
    inStock,
    availability,
    reviews: Object.keys(reviews).length > 0 ? reviews : undefined,
    imageUrl,
    isPrimeEligible,
    deliveryInfo,
    productUrl,
  }
}