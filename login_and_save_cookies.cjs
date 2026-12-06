#!/usr/bin/env node
// One-shot login helper for the Amazon MCP server.
// Launches Puppeteer (visible) so you can sign in manually without passing
// passwords via environment variables or shell history, then polls until it
// detects a logged-in state and saves cookies with 0600 permissions to
// ~/.config/mcp-server-amazon/amazonCookies.json (or AMAZON_COOKIES_PATH).
//
// Domain is controlled by the AMAZON_DOMAIN env var (default: amazon.com).
// Examples: AMAZON_DOMAIN=amazon.de  AMAZON_DOMAIN=amazon.co.uk

const fs = require("fs");
const os = require("os");
const path = require("path");
const puppeteer = require("puppeteer");

const ALLOWED_AMAZON_DOMAINS = new Set([
  "amazon.com",
  "amazon.co.uk",
  "amazon.de",
  "amazon.fr",
  "amazon.es",
  "amazon.it",
  "amazon.ca",
  "amazon.co.jp",
  "amazon.com.au",
  "amazon.in",
  "amazon.nl",
  "amazon.se",
  "amazon.pl",
  "amazon.com.br",
  "amazon.com.mx",
  "amazon.sg",
  "amazon.ae",
  "amazon.sa",
  "amazon.com.be",
  "amazon.com.tr",
]);

const DOMAIN = (process.env.AMAZON_DOMAIN || "amazon.com").trim().toLowerCase();
if (!ALLOWED_AMAZON_DOMAINS.has(DOMAIN)) {
  console.error(`Invalid AMAZON_DOMAIN "${DOMAIN}". Must be an official Amazon domain (e.g., amazon.com, amazon.de, amazon.co.uk).`);
  process.exit(1);
}

const COOKIE_FILE =
  process.env.AMAZON_COOKIES_PATH ||
  path.join(os.homedir(), ".config", "mcp-server-amazon", "amazonCookies.json");
const POLL_INTERVAL_MS = 2000;
const DEADLINE_MS = 15 * 60 * 1000;

// Anchor domain match to exact domain or subdomain boundary ("(^|\\.)amazon\\.com$").
const DOMAIN_RE = new RegExp("(^|\\.)" + DOMAIN.replace(/\./g, "\\.") + "$");
const SIGNIN_URL =
  `https://www.${DOMAIN}/ap/signin?_encoding=UTF8` +
  `&openid.return_to=https%3A%2F%2Fwww.${DOMAIN}%2F` +
  `&openid.identity=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0%2Fidentifier_select` +
  `&openid.assoc_handle=usflex` +
  `&openid.mode=checkid_setup` +
  `&openid.claimed_id=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0%2Fidentifier_select` +
  `&openid.ns=http%3A%2F%2Fspecs.openid.net%2Fauth%2F2.0`;

function toEditThisCookieFormat(cookies) {
  return cookies.map((c) => {
    const out = {
      domain: c.domain,
      hostOnly: !!c.domain && !c.domain.startsWith("."),
      httpOnly: !!c.httpOnly,
      name: c.name,
      path: c.path || "/",
      sameSite: c.sameSite || null,
      secure: !!c.secure,
      session: !c.expires || c.expires <= 0,
      storeId: null,
      value: c.value,
    };
    if (c.expires && c.expires > 0) out.expirationDate = c.expires;
    return out;
  });
}

async function isLoggedIn(page) {
  let url;
  try { url = page.url(); } catch (_) { return false; }
  if (!url) return false;
  if (/\/ap\/signin/.test(url)) return false;
  if (/\/ap\/mfa/.test(url)) return false;
  if (/\/ap\/cvf\//.test(url)) return false;
  if (!DOMAIN_RE.test(new URL(url).hostname)) return false;
  const greeting = await page
    .$eval("#nav-link-accountList-nav-line-1", (el) => el.textContent.trim())
    .catch(() => null);
  if (!greeting) return false;
  if (/sign\s*in/i.test(greeting)) return false;
  return true;
}

(async () => {
  const browser = await puppeteer.launch({
    headless: false,
    defaultViewport: null,
    args: [
      "--disable-blink-features=AutomationControlled",
      "--window-size=1280,900",
    ],
  });
  const [page] = await browser.pages();
  await page.setUserAgent(
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
  );

  let browserClosed = false;
  browser.on("disconnected", () => { browserClosed = true; });

  console.error(`[login] navigating to ${DOMAIN} sign-in…`);
  await page.goto(SIGNIN_URL, { waitUntil: "domcontentloaded" });

  console.error("");
  console.error("============================================================");
  console.error("  Sign in manually in the open browser window (including");
  console.error("  any CAPTCHA / OTP / device verification).");
  console.error("  The script auto-detects the logged-in homepage and saves");
  console.error(`  cookies to ${COOKIE_FILE} (mode 0600).`);
  console.error("  Do not close the browser yourself.");
  console.error("============================================================");
  console.error("");

  const deadline = Date.now() + DEADLINE_MS;
  let loggedIn = false;
  while (Date.now() < deadline) {
    if (browserClosed) {
      console.error("[login] browser closed before login completed. Aborting.");
      process.exit(2);
    }
    if (await isLoggedIn(page)) { loggedIn = true; break; }
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
  if (!loggedIn) {
    console.error("[login] timed out before detecting logged-in state. Aborting.");
    await browser.close().catch(() => {});
    process.exit(2);
  }

  await new Promise((r) => setTimeout(r, 1500));

  const client = await page.target().createCDPSession();
  const { cookies } = await client.send("Network.getAllCookies");
  const formatted = toEditThisCookieFormat(
    cookies.filter((c) => DOMAIN_RE.test(c.domain.replace(/^\./, "")))
  );

  const cookieDir = path.dirname(COOKIE_FILE);
  fs.mkdirSync(cookieDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(COOKIE_FILE, JSON.stringify(formatted, null, 2), { mode: 0o600 });
  fs.chmodSync(COOKIE_FILE, 0o600);
  console.error(`[login] wrote ${formatted.length} ${DOMAIN} cookies to ${COOKIE_FILE} (mode 0600)`);

  await browser.close().catch(() => {});
})().catch((e) => {
  console.error("[login] error:", e && e.stack ? e.stack : e);
  process.exit(1);
});
