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
