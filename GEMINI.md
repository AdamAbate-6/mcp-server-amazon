# GEMINI.md

This file provides guidance for AI assistants working in this repository, reconciling the project overview in `CLAUDE.md` and the development guidelines in `LLM/CLAUDE.md` with the current codebase.

## Overview

This is an Amazon MCP (Model Context Protocol) Server that enables AI assistants to interact with Amazon services through Puppeteer browser automation and Cheerio HTML parsing, exposed as MCP tools over `stdio`.

## Development Commands

```bash
# Install dependencies (includes Puppeteer)
npm install

# Build TypeScript to JavaScript (compiles src/ -> build/ and sets +x on build/index.js)
npm run build

# Authenticate manually and save session cookies (~/.config/mcp-server-amazon/amazonCookies.json)
node login_and_save_cookies.cjs

# Clean exported timestamped mock HTML/TXT files
npm run clean
```

## Architecture

### Core Components

- **MCP Server** (`src/index.ts`): Defines `McpServer`, `zod` parameter schemas (including strict `/^[A-Z0-9]{10}$/` ASIN validation), and exposes the 8 MCP tools over `StdioServerTransport`.
- **Configuration** (`src/config.ts`): Manages `USE_MOCKS`, `EXPORT_LIVE_SCRAPING_FOR_MOCKS`, `IS_BROWSER_VISIBLE`, `ALLOWED_AMAZON_DOMAINS`, `ASIN_REGEX`, `COOKIES_FILE_PATH`, and `getAmazonDomain()`.
- **Browser & File Utils** (`src/utils.ts`): Loads and domain-filters cookies (`loadAmazonCookiesFile`), launches Puppeteer or connects to an external loopback Chrome via `PUPPETEER_BROWSER_URL` (`createBrowserAndPage`), checks login state (`throwIfNotLoggedIn`), and restricts image fetching (`downloadImageAsBase64`).
- **Products** (`src/products.ts`): `searchProducts` and `getProductDetails`.
- **Cart** (`src/cart.ts`): `getCartContent`, `addToCart`, `removeFromCart`, and `clearCart`.
- **Orders** (`src/orders.ts`): `getOrdersHistory` (delivery name/address PII is intentionally omitted).
- **Login Helper** (`login_and_save_cookies.cjs`): Launches a visible browser for manual Amazon sign-in (including CAPTCHA/OTP/2FA) and writes allowlisted cookies with `0600` permissions.

### Key Dependencies

- `@modelcontextprotocol/sdk`: MCP framework
- `puppeteer`: Browser automation
- `cheerio`: HTML parsing
- `zod`: Schema validation

## Authentication & Security

- **Cookie storage**: Stored outside the repository by default at `~/.config/mcp-server-amazon/amazonCookies.json` (overridable via `AMAZON_COOKIES_PATH`), written with directory mode `0700` and file mode `0600`.
- **Domain allowlist**: Both `login_and_save_cookies.cjs` (`AMAZON_DOMAIN`) and `src/config.ts` (`getAmazonDomain()`) restrict target hostnames to `ALLOWED_AMAZON_DOMAINS`.
- **Browser isolation**: Puppeteer runs with Chromium's OS sandbox and Same-Origin Policy enabled (only `--disable-blink-features=AutomationControlled` is passed).
- **Input validation**: ASINs are validated against `/^[A-Z0-9]{10}$/` in both Zod schemas and feature functions to prevent URL path traversal and CSS selector injection.
- **PII & HTML dumps**: `EXPORT_LIVE_SCRAPING_FOR_MOCKS` defaults to `false` so live authenticated HTML/CSRF tokens are not written to `mocks/`, and `getOrdersHistory` does not scrape or return delivery names or street addresses.

## Mock Mode & Logging

- **Mock Mode**: Toggle `USE_MOCKS` in `src/config.ts` to read static HTML fixtures from `mocks/` instead of hitting live Amazon.
- **Logging**: Errors and operational logs are written to `stderr` (viewed in your MCP client's logs, e.g. `~/Library/Logs/Claude/mcp-server-amazon.log` for Claude Desktop).

## MCP Tools Exposed

1. `search-products`: Search Amazon catalog (`searchTerm`, optional `department` name/alias—automatically scopes Amazon Fresh and Weis Markets via `fpw=alm&almBrandId=...`—optional numeric `departmentNodeId`); returns `storefront`, `activeDepartment`, `availableDepartments`, and `products`
2. `get-product-details`: Get detailed product information (`asin`, optional `storefront`: `"default"` | `"amazon-fresh"` | `"weis"`), including `department` and `breadcrumbs`
3. `get-orders-history`: View past orders (without delivery address PII)
4. `get-cart-content`: View current cart (optional `storefront`: `"default"` | `"amazon-fresh"` | `"weis"`)
5. `add-to-cart`: Add item to cart by ASIN (optional `storefront`: `"default"` | `"amazon-fresh"` | `"weis"`; requires user confirmation)
6. `remove-from-cart`: Remove a single item from the cart by ASIN (optional `storefront`: `"default"` | `"amazon-fresh"` | `"weis"`; requires user confirmation)
7. `clear-cart`: Remove all items from cart (optional `storefront`: `"default"` | `"amazon-fresh"` | `"weis"`; requires user confirmation)
8. `perform-purchase`: Mock-only purchase confirmation stub (does not perform real checkout)

## Development Guidelines

### Adding or Modifying a Feature

1. **Research**: Inspect the Amazon webpage structure and selectors, plus edge cases (empty results, error states, login redirects).
2. **Plan**: Define TypeScript interfaces, browser automation steps, HTML parsing logic, and error handling before editing.
3. **Implement**:
   - Place feature logic in the appropriate domain module (`src/products.ts`, `src/cart.ts`, or `src/orders.ts`) rather than `src/index.ts`.
   - Separate Puppeteer navigation/DOM interaction from Cheerio extraction functions.
   - Use `createBrowserAndPage()` and always call `close()` in a `finally` block (handles both launched and `PUPPETEER_BROWSER_URL` sessions).
   - Check authentication with `throwIfNotLoggedIn(page)`.
   - Support `USE_MOCKS` (reading from `mocks/`) where applicable.
   - Log errors to `stderr` with feature prefixes (e.g., `[ERROR][feature-name]`).
4. **Integrate**: Register the tool in `src/index.ts` with `zod` validation and consistent text/error responses.
5. **Test & Verify**:
   - Add or update a dedicated `src/amazon.<feature>.test.ts` script covering happy paths, edge cases, and invalid inputs.
   - Run `npm run build`, run `node login_and_save_cookies.cjs` to authenticate (if needed), and execute the compiled test script under `build/` (e.g., `node build/amazon.removeFromCart.test.js <ASIN>`).
      - If you get an error (no such file) from puppeteer, you may need to reinstall chrome via puppeteer:
      ```bash
      rm -rf ~/.cache/puppeteer/chrome/*
      npx puppeteer browsers install chrome
      ```
      or if that fails:
      ```bash
      rm -rf ~/.cache/puppeteer/chrome/mac_arm-138.0.7204.168
      unzip -q ~/.cache/puppeteer/chrome/138.0.7204.168-chrome-mac-arm64.zip -d ~/.cache/puppeteer/chrome/mac_arm-138.0.7204.168
      rm ~/.cache/puppeteer/chrome/138.0.7204.168-chrome-mac-arm64.zip
      ```
      or export existing install
      ```bash
      PUPPETEER_EXECUTABLE_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node login_and_save_cookies.cjs
      ```

### Code Quality & Documentation

- Use strict TypeScript interfaces for return types and `zod` for runtime input validation.
- Keep functions focused with shallow nesting and early returns; document non-obvious *why* in comments and add JSDoc to public functions.
- Update `README.md` and `GEMINI.md` when adding or changing MCP tools or configuration.
