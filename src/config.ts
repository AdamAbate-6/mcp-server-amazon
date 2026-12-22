import os from 'os'
import path from 'path'
import { loadAmazonCookiesFile } from './utils.js'

export const IS_BROWSER_VISIBLE = false

/** Use local mock files instead of live scraping */
export const USE_MOCKS = false

/** Export live scraping HTML to mocks for future use (disabled by default to avoid persisting authenticated HTML/PII) */
export const EXPORT_LIVE_SCRAPING_FOR_MOCKS = false

/** Strict allowlist of official Amazon retail domains */
export const ALLOWED_AMAZON_DOMAINS = new Set([
  'amazon.com',
  'amazon.co.uk',
  'amazon.de',
  'amazon.fr',
  'amazon.es',
  'amazon.it',
  'amazon.ca',
  'amazon.co.jp',
  'amazon.com.au',
  'amazon.in',
  'amazon.nl',
  'amazon.se',
  'amazon.pl',
  'amazon.com.br',
  'amazon.com.mx',
  'amazon.sg',
  'amazon.ae',
  'amazon.sa',
  'amazon.com.be',
  'amazon.com.tr',
])

/** Strict ASIN format (10 uppercase alphanumeric characters) */
export const ASIN_REGEX = /^[A-Z0-9]{10}$/

/** Supported Amazon storefronts (standard Amazon vs. Amazon Local Market storefronts like Amazon Fresh & Weis Markets) */
export type AmazonStorefront = 'default' | 'amazon-fresh' | 'weis'

export interface AlmStorefrontConfig {
  /** Base64-encoded ALM brand ID */
  almBrandId: string
  /** Amazon search alias (`i=` / `s=` query param) */
  searchAlias: string
  /** Human-readable storefront name */
  displayName: string
}

/** Allowlisted Amazon Local Market (ALM) storefronts */
export const ALM_STOREFRONTS: Record<Exclude<AmazonStorefront, 'default'>, AlmStorefrontConfig> = {
  'amazon-fresh': {
    almBrandId: 'QW1hem9uIEZyZXNo', // Base64("Amazon Fresh")
    searchAlias: 'amazonfresh',
    displayName: 'Amazon Fresh',
  },
  weis: {
    almBrandId: 'V2VpcyBNYXJrZXRz', // Base64("Weis Markets")
    searchAlias: 'weis',
    displayName: 'Weis Markets',
  },
}

/** Base64-encoded ALM brand ID for Amazon Fresh ("Amazon Fresh") */
export const AMAZON_FRESH_ALM_BRAND_ID = ALM_STOREFRONTS['amazon-fresh'].almBrandId

/** Base64-encoded ALM brand ID for Weis Markets ("Weis Markets") */
export const WEIS_ALM_BRAND_ID = ALM_STOREFRONTS['weis'].almBrandId

/** Type guard for Amazon Local Market (ALM) storefronts */
export function isAlmStorefront(storefront: AmazonStorefront): storefront is Exclude<AmazonStorefront, 'default'> {
  return storefront !== 'default'
}

/** Look up ALM storefront metadata, or null for the default Amazon storefront */
export function getAlmStorefrontConfig(storefront: AmazonStorefront): AlmStorefrontConfig | null {
  return isAlmStorefront(storefront) ? ALM_STOREFRONTS[storefront] : null
}

/**
 * Inspect a product card href (including URL-encoded /sspa/click redirects) for an ALM `almBrandId`.
 * Returns the matching ALM storefront, `'default'` if the URL is a non-ALM product link, or `null` if indeterminate.
 */
export function detectStorefrontFromUrl(rawUrl?: string): AmazonStorefront | null {
  if (!rawUrl) return null

  let decoded = rawUrl
  // Decode up to twice to handle sponsored /sspa/click?url=... nested query strings
  for (let i = 0; i < 2; i++) {
    try {
      const next = decodeURIComponent(decoded)
      if (next === decoded) break
      decoded = next
    } catch {
      break
    }
  }

  const brandMatch = decoded.match(/[?&]almBrandId=([^&#\s"']+)/i)
  if (brandMatch) {
    const brandId = brandMatch[1]
    for (const [storefront, cfg] of Object.entries(ALM_STOREFRONTS)) {
      if (cfg.almBrandId === brandId) {
        return storefront as AmazonStorefront
      }
    }
  }

  if (/(?:^|\/)(?:dp|gp\/product)\/[A-Z0-9]{10}\b/i.test(decoded) && !/[?&]fpw=alm\b/i.test(decoded)) {
    return 'default'
  }

  return null
}

/** Normalize and validate an Amazon storefront identifier. */
export function normalizeStorefront(storefront?: string): AmazonStorefront {
  if (!storefront) return 'default'
  const normalized = storefront.trim().toLowerCase()
  if (normalized === 'default' || normalized === 'standard' || normalized === 'amazon') {
    return 'default'
  }
  if (normalized === 'amazon-fresh' || normalized === 'amazonfresh' || normalized === 'amazon fresh' || normalized === 'fresh') {
    return 'amazon-fresh'
  }
  if (normalized === 'weis' || normalized === 'weis markets' || normalized === 'weis-markets') {
    return 'weis'
  }
  throw new Error(`Invalid storefront "${storefront}". Supported values: "default", "amazon-fresh", "weis".`)
}

/** Build a validated Amazon product page URL for the given storefront. */
export function buildProductUrl(domain: string, asin: string, storefront: AmazonStorefront = 'default'): string {
  if (!ASIN_REGEX.test(asin)) {
    throw new Error('Invalid ASIN provided. ASIN must be a 10-character uppercase alphanumeric string.')
  }
  const base = `https://www.${domain}/-/en/gp/product/${asin}`
  const alm = getAlmStorefrontConfig(storefront)
  if (alm) {
    const params = new URLSearchParams({
      fpw: 'alm',
      almBrandId: alm.almBrandId,
      s: alm.searchAlias,
    })
    return `${base}?${params.toString()}`
  }
  return base
}

/** Build a validated Amazon cart page URL for the given storefront. */
export function buildCartUrl(domain: string, storefront: AmazonStorefront = 'default', ref?: string): string {
  const alm = getAlmStorefrontConfig(storefront)
  if (alm) {
    const params = new URLSearchParams({
      almBrandId: alm.almBrandId,
    })
    return `https://www.${domain}/cart/localmarket?${params.toString()}`
  }
  const base = `https://www.${domain}/-/en/gp/cart/view.html`
  return ref ? `${base}?ref_=${encodeURIComponent(ref)}` : base
}

/** Normalize a cookie domain (strip leading dot and www.) and check if it is an allowed Amazon domain */
export function normalizeAllowedAmazonDomain(rawDomain?: string): string | null {
  if (!rawDomain || typeof rawDomain !== 'string') return null
  let domain = rawDomain.trim().toLowerCase()
  if (domain.startsWith('.')) domain = domain.substring(1)
  if (domain.startsWith('www.')) domain = domain.substring(4)
  return ALLOWED_AMAZON_DOMAINS.has(domain) ? domain : null
}

/**
 * Store cookies outside the repository by default (~/.config/mcp-server-amazon/amazonCookies.json)
 * so workspace tools/agents cannot read live session tokens directly.
 */
export const COOKIES_FILE_PATH =
  process.env.AMAZON_COOKIES_PATH || path.join(os.homedir(), '.config', 'mcp-server-amazon', 'amazonCookies.json')
/**
 * Run `node login_and_save_cookies.cjs` to log in manually and save cookies
 * with restricted file permissions (0600) to COOKIES_FILE_PATH.
 */
export const AMAZON_COOKIES: {
  domain: string
  expirationDate: number
  hostOnly: boolean
  httpOnly: boolean
  name: string
  path: string
  sameSite: 'Strict' | 'Lax' | 'None' | undefined
  secure: boolean
  session: boolean
  storeId: string | null
  value: string
}[] = loadAmazonCookiesFile()

/**
 * Extract the Amazon domain from cookies using a strict allowlist.
 * Returns the domain without the leading dot (e.g., "amazon.com", "amazon.co.uk", "amazon.de")
 */
export function getAmazonDomain(): string {
  if (!AMAZON_COOKIES || AMAZON_COOKIES.length === 0) {
    console.error('[WARN] No cookies found, using default amazon.com domain')
    return 'amazon.com'
  }

  for (const cookie of AMAZON_COOKIES) {
    const allowed = normalizeAllowedAmazonDomain(cookie.domain)
    if (allowed) {
      console.error(`[INFO] Detected Amazon domain from cookies: ${allowed}`)
      return allowed
    }
  }

  console.error('[WARN] Could not detect an allowlisted Amazon domain from cookies, using default amazon.com')
  return 'amazon.com'
}
