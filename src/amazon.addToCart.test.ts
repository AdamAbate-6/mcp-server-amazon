import { addToCart, getCartContent } from './cart.js'
import { searchProducts } from './products.js'
import { AmazonStorefront, buildProductUrl, normalizeStorefront, USE_MOCKS } from './config.js'

async function testAlmAddToCartValidation() {
  console.log('🏷️  Test 0: ALM (Amazon Fresh) storefront URL & input validation')
  console.log('-'.repeat(50))

  const freshUrl = buildProductUrl('amazon.com', 'B00TDP5DTQ', 'amazon-fresh')
  const expectedUrl = 'https://www.amazon.com/-/en/gp/product/B00TDP5DTQ?fpw=alm&almBrandId=QW1hem9uIEZyZXNo&s=amazonfresh'
  if (freshUrl !== expectedUrl) {
    throw new Error(`Expected ALM product URL "${expectedUrl}", got "${freshUrl}"`)
  }

  const weisUrl = buildProductUrl('amazon.com', 'B00TDP5DTQ', 'weis')
  const expectedWeisUrl = 'https://www.amazon.com/-/en/gp/product/B00TDP5DTQ?fpw=alm&almBrandId=V2VpcyBNYXJrZXRz&s=weis'
  if (weisUrl !== expectedWeisUrl) {
    throw new Error(`Expected Weis ALM product URL "${expectedWeisUrl}", got "${weisUrl}"`)
  }

  if (
    normalizeStorefront('amazon-fresh') !== 'amazon-fresh' ||
    normalizeStorefront('Amazon Fresh') !== 'amazon-fresh' ||
    normalizeStorefront('weis') !== 'weis' ||
    normalizeStorefront('Weis Markets') !== 'weis'
  ) {
    throw new Error('normalizeStorefront failed to normalize ALM storefront aliases')
  }

  let rejectedInvalidStorefront = false
  try {
    await addToCart('B00TDP5DTQ', 'invalid-storefront' as AmazonStorefront)
  } catch {
    rejectedInvalidStorefront = true
  }
  if (!rejectedInvalidStorefront) {
    throw new Error('Expected addToCart to reject invalid storefront')
  }

  let rejectedInvalidAsin = false
  try {
    await addToCart('../../evil', 'amazon-fresh')
  } catch {
    rejectedInvalidAsin = true
  }
  if (!rejectedInvalidAsin) {
    throw new Error('Expected addToCart to reject invalid ASIN for amazon-fresh storefront')
  }

  console.log('✅ ALM validation & URL tests passed')
}

async function getTestFreshProductASIN(): Promise<string> {
  const cliAsin = process.argv.find(arg => /^[A-Z0-9]{10}$/.test(arg))
  if (cliAsin) {
    console.log(`Using CLI-provided Fresh ASIN: ${cliAsin}`)
    return cliAsin
  }

  try {
    const searchTerms = ['lindt', 'bananas', 'organic milk']
    for (const term of searchTerms) {
      console.log(`Searching Amazon Fresh for "${term}" to find an ALM product...`)
      const { products: results, storefront } = await searchProducts(term, { department: 'Amazon Fresh' })
      if (storefront !== 'amazon-fresh') {
        throw new Error(`Expected search storefront "amazon-fresh", got "${storefront}"`)
      }

      const candidate = results.find(p => p.asin && !p.isSponsored && p.price) || results.find(p => p.asin)
      if (candidate) {
        console.log(`Found Amazon Fresh product: ${candidate.title} (${candidate.asin})`)
        return candidate.asin
      }
    }
    throw new Error('Could not find any Amazon Fresh products')
  } catch (error) {
    console.error('Error finding Amazon Fresh product:', error)
    return 'B00TDP5DTQ' // Lindt Excellence Chocolate Bar (known Fresh/Grocery ASIN)
  }
}

async function testAddToCartAmazonFresh() {
  if (USE_MOCKS) {
    console.log('Skipping Amazon Fresh (ALM) addToCart test because USE_MOCKS is enabled')
    return
  }

  console.log('\n\n--------------------------------------')
  console.log('Testing ALM add to cart (Amazon Fresh storefront)...')

  try {
    const testAsin = await getTestFreshProductASIN()
    console.log(`\nTesting addToCart("${testAsin}", "amazon-fresh")`)

    const result = await addToCart(testAsin, 'amazon-fresh')
    console.log('Result:', result)

    if (!result.success || result.storefront !== 'amazon-fresh') {
      console.log('❌ Test failed: Product was not added to Amazon Fresh cart')
      return
    }
    console.log('✅ Test passed: Product successfully added to Amazon Fresh cart')

    // Verify item appears in the separate Amazon Fresh cart
    console.log('\nVerifying item in Amazon Fresh cart via getCartContent("amazon-fresh")...')
    const freshCart = await getCartContent('amazon-fresh')
    console.log(`Fresh cart items: ${freshCart.items.length}, subtotal: ${freshCart.subtotal || 'N/A'}`)
    const foundInFreshCart = freshCart.items.some(item => item.asin === testAsin)
    if (foundInFreshCart) {
      console.log(`✅ Verified ASIN ${testAsin} is present in Amazon Fresh cart`)
    } else {
      console.log(`⚠️  Added ${testAsin}, but did not find it in getCartContent("amazon-fresh") items`)
    }
  } catch (error) {
    console.error('❌ Amazon Fresh addToCart test failed with error:', error)
  }
}

async function getTestProductASIN() {
  try {
    // Search for products that are commonly available and likely to have add to cart functionality
    const searchTerms = ['usb cable', 'hdmi cable', 'phone charger', 'mouse pad'];

    for (const term of searchTerms) {
      console.log(`Searching for "${term}" to find a product to add to cart...`);
      const { products: results } = await searchProducts(term);

      if (results && results.length > 0) {
        // Find a product that's not sponsored and is Prime eligible (more likely to be in stock)
        const idealProduct = results.find(p =>
          p.asin &&
          !p.title.toLowerCase().includes('sponsored') &&
          p.isPrimeEligible &&
          p.price // Has a price, indicating it's available
        );

        if (idealProduct) {
          console.log(`Found product: ${idealProduct.title} (${idealProduct.asin})`);
          return idealProduct.asin;
        }

        // Fallback to any product with a price
        const anyProduct = results.find(p => p.asin && p.price);
        if (anyProduct) {
          console.log(`Found product: ${anyProduct.title} (${anyProduct.asin})`);
          return anyProduct.asin;
        }
      }
    }

    throw new Error('Could not find any suitable products to test');
  } catch (error) {
    console.error('Error finding test product:', error);
    // Return a commonly available ASIN as fallback
    return 'B07THHPGCV'; // Common USB cable
  }
}

async function testAddToCart() {
  if (USE_MOCKS) {
    console.log('Skipping addToCart test because USE_MOCKS is enabled')
    return
  }

  try {
    // Get a dynamic ASIN from search results
    const testAsin = await getTestProductASIN();

    console.log(`\nTesting addToCart with ASIN: ${testAsin}`)

    const result = await addToCart(testAsin)
    console.log('Result:', result)

    if (result.success) {
      console.log('✅ Test passed: Product successfully added to cart')
    } else {
      console.log('❌ Test failed: Product was not added to cart')
    }
  } catch (error) {
    console.error('❌ Test failed with error:', error)
  }
}

async function testAddToCartWithOptions() {
  if (USE_MOCKS) {
    console.log('Skipping addToCart test with options because USE_MOCKS is enabled')
    return
  }

  console.log('\n\n--------------------------------------')
  console.log('Testing add to cart with products that may have options...')

  try {
    // Search for products that often have subscribe & save options
    console.log('Searching for products with subscribe & save options...');
    const { products: results } = await searchProducts('paper towels');

    const subscribeProduct = results.find(p =>
      p.asin &&
      (p.title.toLowerCase().includes('pack') ||
        p.title.toLowerCase().includes('count') ||
        p.title.toLowerCase().includes('rolls'))
    );

    if (subscribeProduct) {
      console.log(`\nTesting with product that may have subscribe & save: ${subscribeProduct.title}`);
      console.log(`ASIN: ${subscribeProduct.asin}`);

      try {
        const result = await addToCart(subscribeProduct.asin);
        console.log('Result:', result);

        if (result.success) {
          console.log('✅ Test passed: Product with options successfully added to cart');
        }
      } catch (error: any) {
        console.log('Note: Product may require additional interaction:', error.message);
      }
    }
  } catch (error) {
    console.error('Could not test products with options:', error);
  }
}

async function getTestWeisProductASIN(): Promise<string> {
  const cliAsin = process.argv.find(arg => /^[A-Z0-9]{10}$/.test(arg))
  if (cliAsin) {
    console.log(`Using CLI-provided Weis ASIN: ${cliAsin}`)
    return cliAsin
  }

  const searchTerms = ['bananas', 'milk', 'bread']
  for (const term of searchTerms) {
    console.log(`Searching Weis Markets for "${term}" to find an ALM product...`)
    const { products: results, storefront } = await searchProducts(term, { department: 'Weis Markets' })
    if (storefront !== 'weis') {
      throw new Error(`Expected search storefront "weis", got "${storefront}"`)
    }

    const candidate = results.find(p => p.asin && !p.isSponsored && p.price) || results.find(p => p.asin)
    if (candidate) {
      console.log(`Found Weis Markets product: ${candidate.title} (${candidate.asin})`)
      return candidate.asin
    }
  }
  throw new Error('Could not find any Weis Markets products')
}

async function testAddToCartWeis() {
  if (USE_MOCKS) {
    console.log('Skipping Weis Markets (ALM) addToCart test because USE_MOCKS is enabled')
    return
  }

  console.log('\n\n--------------------------------------')
  console.log('Testing ALM add to cart (Weis Markets storefront)...')

  try {
    const testAsin = await getTestWeisProductASIN()
    console.log(`\nTesting addToCart("${testAsin}", "weis")`)

    const result = await addToCart(testAsin, 'weis')
    console.log('Result:', result)

    if (!result.success || result.storefront !== 'weis') {
      console.log('❌ Test failed: Product was not added to Weis Markets cart')
      return
    }
    console.log('✅ Test passed: Product successfully added to Weis Markets cart')

    console.log('\nVerifying item in Weis Markets cart via getCartContent("weis")...')
    const weisCart = await getCartContent('weis')
    console.log(`Weis cart items: ${weisCart.items.length}, subtotal: ${weisCart.subtotal || 'N/A'}`)
    const foundInWeisCart = weisCart.items.some(item => item.asin === testAsin)
    if (foundInWeisCart) {
      console.log(`✅ Verified ASIN ${testAsin} is present in Weis Markets cart`)
    } else {
      console.log(`⚠️  Added ${testAsin}, but did not find it in getCartContent("weis") items`)
    }
  } catch (error) {
    console.error('❌ Weis Markets addToCart test failed with error:', error)
  }
}

// Run test if this file is executed directly
// Usage:
//   node build/amazon.addToCart.test.js                  (runs all tests)
//   node build/amazon.addToCart.test.js --fresh-only     (runs ALM validation + Amazon Fresh add-to-cart only)
//   node build/amazon.addToCart.test.js --weis-only      (runs ALM validation + Weis Markets add-to-cart only)
//   node build/amazon.addToCart.test.js --weis-only <ASIN>
if (import.meta.url === `file://${process.argv[1]}`) {
  (async () => {
    const freshOnly = process.argv.includes('--fresh-only')
    const weisOnly = process.argv.includes('--weis-only')
    console.log('=== Amazon Add to Cart Test ===\n');
    await testAlmAddToCartValidation();
    if (!freshOnly && !weisOnly) {
      await testAddToCart();
      await testAddToCartWithOptions();
    }
    if (!weisOnly) {
      await testAddToCartAmazonFresh();
    }
    if (!freshOnly) {
      await testAddToCartWeis();
    }
    console.log('\n=== Tests completed ===');
  })();
}