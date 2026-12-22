import fs from 'fs'
import puppeteer from 'puppeteer'
import { COOKIES_FILE_PATH, AMAZON_COOKIES, IS_BROWSER_VISIBLE, normalizeAllowedAmazonDomain } from './config.js'

const ALLOWED_IMAGE_HOSTS = new Set([
  'm.media-amazon.com',
  'images-na.ssl-images-amazon.com',
  'images-eu.ssl-images-amazon.com',
  'images-fe.ssl-images-amazon.com',
  'images-amazon.com',
])

/** Get the current timestamp like "2024-06-06_15-30-45" */
export function getTimestamp() {
  const now = new Date()
  const pad = (n: number) => n.toString().padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(
    now.getSeconds()
  )}`
}

export function loadAmazonCookiesFile() {
  if (fs.existsSync(COOKIES_FILE_PATH)) {
    try {
      const json = JSON.parse(fs.readFileSync(COOKIES_FILE_PATH, 'utf-8'))
      if (!Array.isArray(json)) {
        throw new Error('Cookies file must contain a JSON array.')
      }
      console.error('[INFO] Loaded Amazon cookies from file')
      return json
        .filter((cookie: any) => cookie && normalizeAllowedAmazonDomain(cookie.domain) !== null)
        .map((cookie: any) => ({
          ...cookie,
          // Ensure sameSite is set to a valid value
          sameSite: cookie.sameSite || 'Lax',
        }))
    } catch (error: any) {
      throw new Error(`Error reading or parsing cookies file: ${error.message}`)
    }
  } else {
    throw new Error(
      `No amazonCookies.json file found at ${COOKIES_FILE_PATH}. Please run login_and_save_cookies.cjs to sign in and save cookies.`
    )
  }
}

  const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])

  export interface BrowserSession {
    browser: puppeteer.Browser
    page: puppeteer.Page
    /** Closes the opened page and either disconnects (external browser) or closes the launched browser. */
    close: () => Promise<void>
  }

  function getValidatedBrowserUrl(): string | null {
    const raw = process.env.PUPPETEER_BROWSER_URL?.trim()
    if (!raw) return null
    const parsed = new URL(raw)
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
      throw new Error(`PUPPETEER_BROWSER_URL must point to a loopback address (localhost / 127.0.0.1 / [::1]), got: ${parsed.hostname}`)
    }
    return parsed.toString()
  }

  export async function createBrowserAndPage(): Promise<BrowserSession> {
    const externalBrowserUrl = getValidatedBrowserUrl()
    let browser: puppeteer.Browser

    if (externalBrowserUrl) {
      // Connect to an externally launched Chrome (e.g. outside an MCP client's OS sandbox)
      browser = await puppeteer.connect({
        browserURL: externalBrowserUrl,
        defaultViewport: null,
      })
      console.error(`[INFO] Connected to external Chrome at ${externalBrowserUrl}`)
    } else {
      // Launch Puppeteer with Chromium sandbox and Same-Origin Policy enabled
      browser = await puppeteer.launch({
        headless: !IS_BROWSER_VISIBLE,
        devtools: false,
        args: ['--disable-blink-features=AutomationControlled'],
        ignoreDefaultArgs: ['--enable-automation'],
        defaultViewport: null,
      })
    }

    // Set cookies if available
    if (AMAZON_COOKIES?.length > 0) {
      await browser.setCookie(...AMAZON_COOKIES)
      console.error('[INFO] Set Amazon cookies in the browser')
    } else {
      console.error('[WARN] No Amazon cookies found, proceeding without them')
    }

    const page = await browser.newPage()

    // Remove automation indicators
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'webdriver', {
        get: () => undefined,
      })
    })

    // Set user agent and Client Hints metadata so headless Chromium does not send "HeadlessChrome" in Sec-CH-UA
    await page.setUserAgent(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36',
      {
        architecture: 'arm',
        bitness: '64',
        brands: [
          { brand: 'Chromium', version: '138' },
          { brand: 'Google Chrome', version: '138' },
          { brand: 'Not)A;Brand', version: '99' },
        ],
        fullVersion: '138.0.0.0',
        fullVersionList: [
          { brand: 'Chromium', version: '138.0.0.0' },
          { brand: 'Google Chrome', version: '138.0.0.0' },
          { brand: 'Not)A;Brand', version: '99.0.0.0' },
        ],
        mobile: false,
        model: '',
        platform: 'macOS',
        platformVersion: '15.0.0',
      }
    )

    await page.setExtraHTTPHeaders({
      'Accept-Language': 'en-US,en;q=0.9',
    })

    // Set viewport
    await page.setViewport({ width: 1366, height: 768 })

    const close = async () => {
      if (externalBrowserUrl) {
        await page.close().catch(() => { })
        await browser.disconnect()
      } else {
        await browser.close()
      }
    }

    return { browser, page, close }
  }

  export async function downloadImageAsBase64(url: string): Promise<string> {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' || !ALLOWED_IMAGE_HOSTS.has(parsed.hostname.toLowerCase())) {
      throw new Error(`Refusing to fetch image from untrusted host: ${parsed.hostname}`)
    }
    const response = await fetch(parsed.toString())
    const arrayBuffer = await response.arrayBuffer()
    const buffer = Buffer.from(arrayBuffer)
    const b64 = buffer.toString('base64')
    return `${b64}`
  }

  export async function throwIfNotLoggedIn(page: puppeteer.Page): Promise<void> {
    const isLoginPage = (await page.$('#ap_email')) !== null || (await page.$('#signInSubmit')) !== null
    if (isLoginPage) {
      throw new Error('You need to be logged in to access this feature. Please log in to Amazon first and then try again.')
    }
  }
