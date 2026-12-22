import * as cheerio from 'cheerio'
import fs from 'fs'
import {
  USE_MOCKS,
  EXPORT_LIVE_SCRAPING_FOR_MOCKS,
  ASIN_REGEX,
  AmazonStorefront,
  buildCartUrl,
  buildProductUrl,
  getAlmStorefrontConfig,
  getAmazonDomain,
  isAlmStorefront,
  normalizeStorefront,
} from './config.js'
import { createBrowserAndPage, getTimestamp, throwIfNotLoggedIn } from './utils.js'

const __dirname = new URL('.', import.meta.url).pathname

const CART_CONTAINER_SELECTOR =
  '#sc-active-cart, #localmarket-full-cart, #localmarket-full-cart-container, #sc-expanded-cart-localmarket, #sc-expanded-cart-items, #sc-localmarket-cart, #sc-retail-cart-container, #activeCartViewForm, .sc-cart-item, .sc-empty-cart-banner'
const DELETE_BUTTON_SELECTOR = 'span[data-action="delete-active"], input[data-action="delete"], input[value="Delete"]'
const ALM_ADD_TO_CART_SELECTORS = [
  '#freshAddToCartButton input[type="submit"]',
  '#freshAddToCartButton button',
  '#freshAddToCartButton',
  '#alm-add-to-cart-button input[type="submit"]',
  '#alm-add-to-cart-button button',
  '#alm-add-to-cart-button',
  '#add-to-cart-button',
]

// ##################################
// Cart Content Types
// ##################################

interface CartItem {
  title: string
  price: string
  quantity: number
  image?: string
  productUrl?: string
  asin?: string
  availability: string
  isSelected: boolean
}

interface CartContent {
  storefront: AmazonStorefront
  isEmpty: boolean
  items: CartItem[]
  subtotal?: string
  totalItems?: number
}

// ##################################
// Get Cart Content
// ##################################

export async function getCartContent(storefront?: AmazonStorefront): Promise<CartContent> {
  const resolvedStorefront = normalizeStorefront(storefront)

  let html: string
  if (USE_MOCKS) {
    console.error('[INFO][get-cart-content] Fetching cart content from mocks')
    const mockPath = `${__dirname}/../mocks/getCartContent.html`
    html = fs.readFileSync(mockPath, 'utf-8')
  } else {
    const domain = getAmazonDomain()
    const url = buildCartUrl(domain, resolvedStorefront, 'nav_cart')
    console.error(`[INFO][get-cart-content] Fetching ${resolvedStorefront} cart content from ${url}`)

    const { page, close } = await createBrowserAndPage()

    try {
      // Navigate to the cart page (use domcontentloaded since Amazon keeps background telemetry requests open)
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })

      // Handle login if needed
      await throwIfNotLoggedIn(page)

      // Wait for the cart content to load
      try {
        await page.waitForSelector(CART_CONTAINER_SELECTOR, { timeout: 10000 })
      } catch (e) {
        const diag = await page
          .evaluate(() => ({
            url: window.location.href,
            title: document.title,
            cartIds: Array.from(document.querySelectorAll('[id*="cart" i], [id*="alm" i], [id*="fresh" i]'))
              .map(el => el.id)
              .filter(Boolean)
              .slice(0, 25),
            asinCount: document.querySelectorAll('[data-asin]').length,
          }))
          .catch(() => null)
        console.error(`[ERROR][get-cart-content] ${resolvedStorefront} cart container diagnostics:`, diag)
        throw new Error(
          `[INFO][get-cart-content] Could not find ${resolvedStorefront} cart container. Ensure you are logged in and the cart is accessible.`
        )
      }

      if (EXPORT_LIVE_SCRAPING_FOR_MOCKS) {
        // Export only the `#sc-active-cart` content to a mock file
        const timestamp = getTimestamp()
        const mockPath = `${__dirname}/../mocks/getCartContent_${timestamp}.html`
        const cartHtml = await page.$eval('#sc-active-cart, #sc-localmarket-cart, #activeCartViewForm', el => el.outerHTML)
        fs.writeFileSync(mockPath, cartHtml)
        console.error(`[INFO][get-cart-content] Exported cart container HTML to ${mockPath}`)
      }

      // Get the HTML content after JavaScript execution
      html = await page.content()
    } finally {
      await close()
    }
  }

  const $ = cheerio.load(html)
  return extractCartPageData($, resolvedStorefront)
}

function extractCartPageData($: cheerio.CheerioAPI, storefront: AmazonStorefront = 'default'): CartContent {
  const isAlm = isAlmStorefront(storefront)
  let $cartContainer = isAlm
    ? $('#sc-expanded-cart-localmarket, #localmarket-full-cart, #localmarket-full-cart-container, #sc-active-cart').first()
    : $('#sc-active-cart')
  if ($cartContainer.length === 0 && isAlm) {
    $cartContainer = $('#sc-localmarket-cart, #sc-retail-cart-container, #activeCartViewForm').first()
  }

  // Check if cart is empty
  const emptyCartText = $cartContainer.text()
  if (
    $cartContainer.length === 0 ||
    /your (amazon(\s+fresh)?|weis(\s+markets)?|local\s+market)\s+cart is empty/i.test(emptyCartText) ||
    $('.sc-empty-cart-banner').length > 0
  ) {
    return {
      storefront,
      isEmpty: true,
      items: [],
    }
  }

  // Extract cart items
  const items: CartItem[] = []
  $cartContainer.find('[data-asin]').each((_index, element) => {
    const $item = $(element)

    // Extract basic item information
    const titleElement = $item.find('a.sc-product-title, .sc-item-product-title-cont a, .sc-product-title').first()
    const title = (titleElement.find('.a-truncate-full').text() || titleElement.text()).trim()
    const price =
      $item.find('.apex-price-to-pay-value .a-offscreen').text().trim() ||
      $item.find('.sc-product-price').text().trim() ||
      $item.find('.sc-price').first().text().trim() ||
      $item.find('.a-price .a-offscreen').first().text().trim()
    const quantityElement = $item.find('[data-a-selector="value"]').text().trim()
    const quantity = parseInt(quantityElement) || 1

    // Extract optional information
    const image = $item.find('.sc-product-image').attr('src')
    const productUrl = $item.find('.sc-product-link').attr('href')
    const asin = $item.attr('data-asin')
    const availability = $item.find('.sc-product-availability').text().trim() || 'Unknown'
    const isSelected = $item.find('input[type="checkbox"]').is(':checked')

    console.error(`[INFO][get-cart-content] Extracted ASIN: ${asin}, Price: ${price}, Quantity: ${quantity}, item: ${title}`)
    // Only add items with valid titles and prices
    if (title && price) {
      items.push({
        title,
        price,
        quantity,
        image,
        productUrl,
        asin,
        availability,
        isSelected,
      })
    }
  })

  // Extract subtotal information
  const subtotal =
    $cartContainer.find('#sc-subtotal-amount-activecart .sc-price').text().trim() ||
    $cartContainer.find('#sc-subtotal-sections-container-fresh-activecart .sc-price').first().text().trim() ||
    $cartContainer.find('#sc-subtotal-sections-container-fresh-buybox .sc-price').first().text().trim() ||
    $cartContainer.find('[id*="sc-subtotal-sections-container"][id*="activecart"] .sc-price').first().text().trim() ||
    $cartContainer.find('[id*="sc-subtotal-sections-container"][id*="buybox"] .sc-price').first().text().trim() ||
    $cartContainer.find('.sc-subtotal .sc-price').first().text().trim()

  const totalItemsText =
    $cartContainer.find('#sc-subtotal-label-activecart').text().trim() ||
    $cartContainer.find('#sc-subtotal-sections-container-fresh-activecart').text().trim() ||
    $cartContainer.find('#sc-subtotal-sections-container-fresh-buybox').text().trim() ||
    $cartContainer.find('[id*="sc-subtotal-sections-container"][id*="activecart"]').text().trim() ||
    $cartContainer.find('[id*="sc-subtotal-sections-container"][id*="buybox"]').text().trim()
  const totalItemsMatch = totalItemsText.match(/\((\d+)\s+item/)
  const totalItems = totalItemsMatch ? parseInt(totalItemsMatch[1]) : items.length

  return {
    storefront,
    isEmpty: items.length === 0,
    items,
    subtotal,
    totalItems,
  }
}

// ##################################
// Add to Cart
// ##################################

export async function addToCart(
  asin: string,
  storefront?: AmazonStorefront
): Promise<{ success: boolean; message: string; storefront: AmazonStorefront }> {
  if (!asin || !ASIN_REGEX.test(asin)) {
    throw new Error('Invalid ASIN provided. ASIN must be a 10-character uppercase alphanumeric string.')
  }
  const resolvedStorefront = normalizeStorefront(storefront)

  const domain = getAmazonDomain()
  const url = buildProductUrl(domain, asin, resolvedStorefront)
  console.error(`[INFO][add-to-cart] Adding product ${asin} to ${resolvedStorefront} cart from ${url}`)

  const { page, close } = await createBrowserAndPage()

  try {
    // Navigate to the product page (use domcontentloaded since Amazon keeps background telemetry requests open)
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })

    // Handle login if needed
    await throwIfNotLoggedIn(page)

    // Wait for the page to load completely
    await page.waitForSelector('body', { timeout: 10000 })

    const almConfig = getAlmStorefrontConfig(resolvedStorefront)
    if (almConfig) {
      // Guard against silent fallback to the standard Amazon buy box when an item is unavailable in this ALM storefront
      const hasAlmContext = await page.evaluate(() => {
        const href = window.location.href
        const urlHasAlm = href.includes('almBrandId=') || href.includes('fpw=alm')
        const domHasAlm = Boolean(
          document.querySelector('#freshAddToCartButton, #alm-add-to-cart-button, #almLogo, #fresh-merchant-info, [data-alm-brand-id]')
        )
        return urlHasAlm || domHasAlm
      })
      if (!hasAlmContext) {
        throw new Error(
          `Product ${asin} did not load in ${almConfig.displayName} storefront mode. It may not be available in ${almConfig.displayName} for your delivery address.`
        )
      }

      // Snapshot cart count before clicking so we can detect a cart-count increment on ALM pages
      const initialCartCount = await page.evaluate(() => {
        const el = document.querySelector('#nav-cart-count, #alm-cart-count')
        const parsed = el ? parseInt(el.textContent?.trim() || '', 10) : NaN
        return Number.isFinite(parsed) ? parsed : null
      })

      // Wait for an ALM add-to-cart control to render before clicking
      const almSelectorGroup = ALM_ADD_TO_CART_SELECTORS.join(', ')
      await page.waitForSelector(almSelectorGroup, { timeout: 10000 }).catch(() => {})

      // Click the ALM add-to-cart control
      let clickedAlmButton = false
      for (const selector of ALM_ADD_TO_CART_SELECTORS) {
        const btn = await page.$(selector)
        if (btn) {
          await btn.click()
          clickedAlmButton = true
          console.error(`[INFO][add-to-cart] Clicked ${almConfig.displayName} add-to-cart button (${selector})`)
          break
        }
      }
      if (!clickedAlmButton) {
        throw new Error(
          `Could not find a ${almConfig.displayName} Add to Cart button for ${asin}. The item may be out of stock or unavailable in ${almConfig.displayName}.`
        )
      }

      // ALM storefronts may confirm via a banner/smart-wagon, EWC side-cart, inline "in cart" stepper, URL navigation, or cart-count increment
      try {
        await page.waitForFunction(
          (targetAsin: string, prevCount: number | null) => {
            const href = window.location.href
            if (/\/(cart|smart-wagon|huc)\b/i.test(href)) return true

            if (
              document.querySelector(
                '#sw-atc-confirmation, #alm-atc-confirmation, #attachDisplayAddBaseAlert, #NATC_SMART_WAGON_CONF_MSG_SUCCESS, .alm-atc-success'
              )
            ) {
              return true
            }

            // Everywhere Cart (EWC) side drawer showing the added ASIN
            if (document.querySelector(`#ewc-content [data-asin="${targetAsin}"], #ewc-active-cart [data-asin="${targetAsin}"]`)) {
              return true
            }

            // Buy-box inline stepper / "in cart" text after clicking ALM Add to Cart
            const buyBox = document.querySelector('#freshBuyBox, #desktop_buybox, #buybox, #freshAddToCartFeatureDiv, #almAddToCartFeatureDiv')
            if (buyBox) {
              const text = buyBox.textContent || ''
              if (
                /added to (your )?(amazon fresh |weis( markets)? )?(cart|basket)/i.test(text) ||
                /\b\d+\s+in\s+(your\s+)?(amazon fresh |weis( markets)? )?cart\b/i.test(text)
              ) {
                return true
              }
              if (
                buyBox.querySelector(
                  'button[aria-label*="Increase quantity"], button[aria-label*="Decrease quantity"], [data-action*="quantity-stepper"], [class*="quantity-stepper"]'
                )
              ) {
                return true
              }
            }

            // Cart badge count incremented
            if (prevCount !== null) {
              const countEl = document.querySelector('#nav-cart-count, #alm-cart-count')
              const current = countEl ? parseInt(countEl.textContent?.trim() || '', 10) : NaN
              if (Number.isFinite(current) && current > prevCount) return true
            }

            return false
          },
          { timeout: 15000 },
          asin,
          initialCartCount
        )
        console.error(`[INFO][add-to-cart] Successfully added product to ${almConfig.displayName} cart`)
        return {
          success: true,
          storefront: resolvedStorefront,
          message: `Product ${asin} successfully added to ${almConfig.displayName} cart`,
        }
      } catch (error) {
        const diag = await page
          .evaluate(() => ({
            url: window.location.href,
            navCartCount: document.querySelector('#nav-cart-count')?.textContent?.trim() || null,
            freshButtonVisible: Boolean(document.querySelector('#freshAddToCartButton, #alm-add-to-cart-button')?.getBoundingClientRect().height),
            ewcPresent: Boolean(document.querySelector('#ewc-content, #ewc-active-cart')),
          }))
          .catch(() => null)
        console.error(`[ERROR][add-to-cart] ${almConfig.displayName} confirmation diagnostics:`, diag)
        throw new Error(`Could not verify that product ${asin} was added to the ${almConfig.displayName} cart: ${error}`)
      }
    }

    try {
      // Check for subscribe and save option using XPath
      const xpath = "//div[contains(@class, 'accordion-caption')]//span[contains(text(), 'One-time purchase')]"
      const element = await page.waitForSelector(`::-p-xpath(${xpath})`, { timeout: 2000 })
      if (element) {
        console.error(`[INFO][add-to-cart] The item is a subscribe and save product, clicking the one-time purchase option`)
        element.click()
        // Wait for the page to update
        await new Promise(resolve => setTimeout(resolve, 2000))
      } else {
        console.error('[INFO][add-to-cart] No subscribe and save option found, proceeding to add to cart')
      }
    } catch (error) {
      console.error(`[INFO][add-to-cart] Error checking for subscribe and save option: ${error}`)
    }

    // Find and click the add to cart button
    try {
      await page.waitForSelector('#add-to-cart-button', { timeout: 10000 })
      await page.click('#add-to-cart-button')
      console.error('[INFO][add-to-cart] Clicked add to cart button')
    } catch (error) {
      throw new Error(`Could not find or click the add to cart button: ${error}`)
    }

    // If there is an insurance option, refuse it
    try {
      await page.waitForSelector('#productTitle', { timeout: 1000 })
      await page.click('#productTitle', { delay: 100 })
      await page.click('#attachSiNoCoverage', { delay: 300 })
    } catch (error) {
      console.error(`[WARNING][add-to-cart] Failed to click insurance option (it may not have been presented):`, error)
    }

    // Wait for the confirmation page/modal
    try {
      await page.waitForSelector('#sw-atc-confirmation', { timeout: 15000 })

      // Check for success message
      const confirmationText = await page.$eval('#sw-atc-confirmation', el => el.textContent || '')

      if (!confirmationText.includes('Added to cart') && !confirmationText.includes('Added to basket')) {
        throw new Error(`Unexpected confirmation message: ${confirmationText}`)
      }

      console.error('[INFO][add-to-cart] Successfully added product to cart')
      return {
        success: true,
        storefront: resolvedStorefront,
        message: `Product ${asin} successfully added to cart`,
      }
    } catch (error) {
      throw new Error(`Could not verify that the product was added to cart: ${error}`)
    }
  } finally {
    await close()
  }
}

// ##################################
// Clear Cart
// ##################################

export async function clearCart(storefront?: AmazonStorefront) {
  const resolvedStorefront = normalizeStorefront(storefront)
  const domain = getAmazonDomain()
  const url = buildCartUrl(domain, resolvedStorefront)
  console.error(`[INFO][clear-cart] Clearing ${resolvedStorefront} cart at ${url}`)

  const { page, close } = await createBrowserAndPage()

  try {
    // Navigate to the cart page (use domcontentloaded since Amazon keeps background telemetry requests open)
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })

    // Handle login if needed
    await throwIfNotLoggedIn(page)

    // Wait for the cart to load
    await page.waitForSelector(CART_CONTAINER_SELECTOR, { timeout: 10000 })

    // Find all delete buttons
    const deleteButtons = await page.$$(DELETE_BUTTON_SELECTOR)

    if (deleteButtons.length === 0) {
      console.error(`[INFO][clear-cart] No items found in ${resolvedStorefront} cart to remove`)
      return {
        success: true,
        storefront: resolvedStorefront,
        message: `No items found in ${resolvedStorefront} cart to remove`,
        itemsRemoved: 0,
      }
    }

    console.error(`[INFO][clear-cart] Found ${deleteButtons.length} items to remove`)

    let itemsRemoved = 0

    // Click each delete button with delay
    for (let i = 0; i < deleteButtons.length; i++) {
      try {
        // Re-query the delete buttons as DOM changes after each deletion
        const currentDeleteButtons = await page.$$(DELETE_BUTTON_SELECTOR)

        if (currentDeleteButtons.length === 0) {
          console.error('[INFO][clear-cart] No more items to delete')
          break
        }

        // Click the first available delete button
        await currentDeleteButtons[0].click()
        itemsRemoved++

        console.error(`[INFO][clear-cart] Removed item ${itemsRemoved}`)

        // Wait for the page to update after deletion
        if (i < deleteButtons.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 800))
        }
      } catch (error) {
        console.error(`[WARNING][clear-cart] Failed to remove item ${i + 1}:`, error)
      }
    }

    console.error(`[INFO][clear-cart] Successfully removed ${itemsRemoved} items from ${resolvedStorefront} cart`)

    return {
      success: true,
      storefront: resolvedStorefront,
      message: `Successfully cleared ${resolvedStorefront} cart. Removed ${itemsRemoved} items.`,
      itemsRemoved,
    }
  } catch (error: any) {
    console.error('[ERROR][clear-cart] Error clearing cart:', error)
    throw new Error(`Failed to clear cart: ${error.message}`)
  } finally {
    await close()
  }
}

// ##################################
// Remove a single item from Cart (by ASIN)
// ##################################

export async function removeFromCart(
  asin: string,
  storefront?: AmazonStorefront
): Promise<{ success: boolean; message: string; itemsRemoved: number; storefront: AmazonStorefront }> {
  if (!asin || !ASIN_REGEX.test(asin)) {
    throw new Error('Invalid ASIN provided. ASIN must be a 10-character uppercase alphanumeric string.')
  }
  const resolvedStorefront = normalizeStorefront(storefront)

  const domain = getAmazonDomain()
  const url = buildCartUrl(domain, resolvedStorefront)
  console.error(`[INFO][remove-from-cart] Removing product ${asin} from ${resolvedStorefront} cart at ${url}`)

  const { page, close } = await createBrowserAndPage()

  try {
    // Navigate to the cart page (use domcontentloaded since Amazon keeps background telemetry requests open)
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })

    // Handle login if needed
    await throwIfNotLoggedIn(page)

    // Wait for the cart to load
    await page.waitForSelector(CART_CONTAINER_SELECTOR, { timeout: 10000 })

    // Scope to the active-cart row for this ASIN so we never touch a different item.
    const rowSelector = isAlmStorefront(resolvedStorefront)
      ? `#sc-expanded-cart-localmarket [data-asin="${asin}"], #localmarket-full-cart [data-asin="${asin}"], #sc-active-cart [data-asin="${asin}"], #activeCartViewForm [data-asin="${asin}"]`
      : `#sc-active-cart [data-asin="${asin}"]`
    const row = await page.$(rowSelector)
    if (!row) {
      console.error(`[INFO][remove-from-cart] ASIN ${asin} not found in ${resolvedStorefront} active cart`)
      return {
        success: false,
        storefront: resolvedStorefront,
        message: `Item with ASIN ${asin} was not found in the ${resolvedStorefront} active cart. Nothing removed.`,
        itemsRemoved: 0,
      }
    }

    const deleteButton = await row.$(DELETE_BUTTON_SELECTOR)
    if (!deleteButton) {
      console.error(`[WARNING][remove-from-cart] Found ASIN ${asin} but no delete button in its row`)
      return {
        success: false,
        storefront: resolvedStorefront,
        message: `Found ASIN ${asin} in ${resolvedStorefront} cart but could not locate its delete button (Amazon DOM may have changed).`,
        itemsRemoved: 0,
      }
    }

    await deleteButton.click()
    console.error(`[INFO][remove-from-cart] Clicked delete for ASIN ${asin}`)

    // Wait for the cart to update, then verify the row is gone (reload to be certain).
    await new Promise(resolve => setTimeout(resolve, 1500))
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 })
    const stillThere = await page.$(rowSelector)
    if (stillThere) {
      return {
        success: false,
        storefront: resolvedStorefront,
        message: `Clicked delete for ASIN ${asin} but it still appears in the ${resolvedStorefront} cart.`,
        itemsRemoved: 0,
      }
    }

    console.error(`[INFO][remove-from-cart] Successfully removed ASIN ${asin} from ${resolvedStorefront} cart`)
    return {
      success: true,
      storefront: resolvedStorefront,
      message: `Successfully removed item ${asin} from ${resolvedStorefront} cart.`,
      itemsRemoved: 1,
    }
  } catch (error: any) {
    console.error('[ERROR][remove-from-cart] Error removing item:', error)
    throw new Error(`Failed to remove item from cart: ${error.message}`)
  } finally {
    await close()
  }
}