import * as cheerio from 'cheerio'
import { buildCartUrl, buildProductUrl } from './config.js'
import { buildSearchUrl, extractSearchResultsPageData, resolveDepartmentAlias, searchProducts } from './products.js'

function testDepartmentHelpers() {
  console.log('\n🏷️  Test 0: Department URL building & sidebar parsing')
  console.log('-'.repeat(30))

  const booksAlias = resolveDepartmentAlias('Books')
  if (booksAlias !== 'stripbooks') throw new Error(`Expected "stripbooks", got "${booksAlias}"`)

  const freshAlias = resolveDepartmentAlias('Amazon Fresh')
  if (freshAlias !== 'amazonfresh') throw new Error(`Expected "amazonfresh", got "${freshAlias}"`)

  const shortFreshAlias = resolveDepartmentAlias('fresh')
  if (shortFreshAlias !== 'amazonfresh') throw new Error(`Expected "amazonfresh", got "${shortFreshAlias}"`)

  const groceryAlias = resolveDepartmentAlias('Grocery')
  if (groceryAlias !== 'grocery') throw new Error(`Expected "grocery", got "${groceryAlias}"`)

  const groceryFullAlias = resolveDepartmentAlias('Grocery & Gourmet Food')
  if (groceryFullAlias !== 'grocery') throw new Error(`Expected "grocery", got "${groceryFullAlias}"`)

  const url = buildSearchUrl('amazon.com', 'usb c cable', { department: 'Electronics', departmentNodeId: '172282' })
  if (url !== 'https://www.amazon.com/s?k=usb+c+cable&i=electronics&rh=n%3A172282') {
    throw new Error(`Unexpected search URL: ${url}`)
  }

  const freshUrl = buildSearchUrl('amazon.com', 'organic milk', { department: 'Amazon Fresh' })
  if (freshUrl !== 'https://www.amazon.com/s?k=organic+milk&i=amazonfresh&fpw=alm&almBrandId=QW1hem9uIEZyZXNo') {
    throw new Error(`Unexpected Amazon Fresh URL: ${freshUrl}`)
  }

  const groceryUrl = buildSearchUrl('amazon.com', 'olive oil', { department: 'Grocery' })
  if (groceryUrl !== 'https://www.amazon.com/s?k=olive+oil&i=grocery') {
    throw new Error(`Unexpected Grocery URL: ${groceryUrl}`)
  }

  const freshProductUrl = buildProductUrl('amazon.com', 'B00TDP5DTQ', 'amazon-fresh')
  if (freshProductUrl !== 'https://www.amazon.com/-/en/gp/product/B00TDP5DTQ?fpw=alm&almBrandId=QW1hem9uIEZyZXNo&s=amazonfresh') {
    throw new Error(`Unexpected Amazon Fresh product URL: ${freshProductUrl}`)
  }

  const freshCartUrl = buildCartUrl('amazon.com', 'amazon-fresh')
  if (freshCartUrl !== 'https://www.amazon.com/cart/localmarket?almBrandId=QW1hem9uIEZyZXNo') {
    throw new Error(`Unexpected Amazon Fresh cart URL: ${freshCartUrl}`)
  }

  const weisAlias = resolveDepartmentAlias('Weis Markets')
  if (weisAlias !== 'weis') throw new Error(`Expected "weis", got "${weisAlias}"`)

  const weisUrl = buildSearchUrl('amazon.com', 'bananas', { department: 'Weis Markets' })
  if (weisUrl !== 'https://www.amazon.com/s?k=bananas&i=weis&fpw=alm&almBrandId=V2VpcyBNYXJrZXRz') {
    throw new Error(`Unexpected Weis Markets search URL: ${weisUrl}`)
  }

  const weisProductUrl = buildProductUrl('amazon.com', 'B00TDP5DTQ', 'weis')
  if (weisProductUrl !== 'https://www.amazon.com/-/en/gp/product/B00TDP5DTQ?fpw=alm&almBrandId=V2VpcyBNYXJrZXRz&s=weis') {
    throw new Error(`Unexpected Weis Markets product URL: ${weisProductUrl}`)
  }

  const weisCartUrl = buildCartUrl('amazon.com', 'weis')
  if (weisCartUrl !== 'https://www.amazon.com/cart/localmarket?almBrandId=V2VpcyBNYXJrZXRz') {
    throw new Error(`Unexpected Weis Markets cart URL: ${weisCartUrl}`)
  }

  let rejectedInvalid = false
  try {
    resolveDepartmentAlias('electronics&evil=1')
  } catch {
    rejectedInvalid = true
  }
  if (!rejectedInvalid) throw new Error('Expected invalid department alias to throw')

  const sampleHtml = `
    <select id="searchDropdownBox">
      <option value="search-alias=aps">All Departments</option>
      <option selected="selected" value="search-alias=amazonfresh">Amazon Fresh</option>
    </select>
    <div id="departments">
      <ul>
        <li id="n/10329849011"><span class="a-text-bold">Amazon Fresh</span></li>
        <li id="n/16310101"><a href="/s?k=milk&rh=n%3A10329849011%2Cn%3A16310101">Grocery &amp; Gourmet Food</a></li>
        <li><a href="/s?k=milk&node=6464939011">Dairy, Cheese &amp; Eggs</a></li>
      </ul>
    </div>
    <div role="listitem" data-asin="B00TDP5DTQ">
      <a href="/Lindt/dp/B00TDP5DTQ?fpw=alm&almBrandId=QW1hem9uIEZyZXNo"><h2 aria-label="Lindt Fresh"></h2></a>
      <span class="a-price" data-a-size="xl"><span class="a-offscreen">$4.99</span></span>
      <button>Add to cart</button>
    </div>
    <div role="listitem" data-asin="B000000001">
      <a href="/Bananas/dp/B000000001?fpw=alm&almBrandId=V2VpcyBNYXJrZXRz"><h2 aria-label="Weis Bananas"></h2></a>
      <span class="a-price" data-a-size="xl"><span class="a-offscreen">$1.49</span></span>
      <span>Out of stock</span>
    </div>
    <div role="listitem" data-asin="B000000002">
      <a href="/Lindt/dp/B000000002?sr=8-2"><h2 aria-label="Lindt Standard Grocery"></h2></a>
      <span class="a-price" data-a-size="xl"><span class="a-offscreen">$5.49</span></span>
      <span>Only 3 left in stock - order soon.</span>
    </div>
  `
  const parsed = extractSearchResultsPageData(cheerio.load(sampleHtml), 'milk', 'amazon-fresh')
  if (parsed.activeDepartment !== 'Amazon Fresh') {
    throw new Error(`Expected activeDepartment "Amazon Fresh", got "${parsed.activeDepartment}"`)
  }
  if (
    parsed.availableDepartments.length !== 2 ||
    parsed.availableDepartments[0].nodeId !== '16310101' ||
    parsed.availableDepartments[1].nodeId !== '6464939011'
  ) {
    throw new Error(`Unexpected availableDepartments: ${JSON.stringify(parsed.availableDepartments)}`)
  }
  if (
    parsed.products.length !== 3 ||
    parsed.products[0].storefront !== 'amazon-fresh' ||
    parsed.products[0].inStock !== true ||
    parsed.products[1].storefront !== 'weis' ||
    parsed.products[1].inStock !== false ||
    parsed.products[1].availability !== 'Out of stock' ||
    parsed.products[2].storefront !== 'default' ||
    parsed.products[2].inStock !== true ||
    !parsed.products[2].availability?.includes('Only 3 left in stock')
  ) {
    throw new Error(
      `Unexpected per-item storefronts/stock: ${JSON.stringify(parsed.products.map(p => [p.asin, p.storefront, p.inStock, p.availability]))}`
    )
  }
  console.log('✅ Department URL, validation, sidebar, storefront, and stock detection tests passed')
}

async function testSearchProducts() {
  console.log('🧪 Testing Amazon Search Products functionality...')
  console.log('='.repeat(50))

  testDepartmentHelpers()

  // Test 1: Basic search functionality
  console.log('\n📦 Test 1: Basic search for "collagen"')
  console.log('-'.repeat(30))
  try {
    const response = await searchProducts('collagen')
    const results = response.products
    console.log(`✅ Found ${results.length} products (activeDepartment: ${response.activeDepartment || 'N/A'}, refinements: ${response.availableDepartments.length})`)

    if (results.length > 0) {
      const firstProduct = results[0]
      console.log(`📍 First product:`)
      console.log(`   ASIN: ${firstProduct.asin}`)
      console.log(`   Title: ${firstProduct.title}`)
      console.log(`   Price: ${firstProduct.price || 'N/A'}`)
      console.log(`   Brand: ${firstProduct.brand || 'N/A'}`)
      console.log(`   Sponsored: ${firstProduct.isSponsored}`)
      console.log(`   Prime: ${firstProduct.isPrimeEligible}`)
      console.log(`   Reviews: ${firstProduct.reviews?.averageRating || 'N/A'} (${firstProduct.reviews?.reviewCount || 'N/A'} reviews)`)
      console.log(`   Delivery: ${firstProduct.deliveryInfo || 'N/A'}`)

      console.log()
      console.log('Logging first 5 products:')
      console.log(results.slice(0, 5))
    }
  } catch (error) {
    console.log(`❌ Error: ${error}`)
  }

  // Test 2: Search within Amazon Fresh department
  console.log('\n🥬 Test 2: Search for "bananas" in department "Amazon Fresh"')
  console.log('-'.repeat(30))
  try {
    const response = await searchProducts('bananas', { department: 'Amazon Fresh' })
    console.log(
      `✅ Found ${response.products.length} products (activeDepartment: ${response.activeDepartment || 'N/A'}, refinements: ${response.availableDepartments.length})`
    )
    if (response.products.length > 0) {
      console.log(`📍 First product: ${response.products[0].asin} - ${response.products[0].title} (${response.products[0].price || 'N/A'})`)
    }
  } catch (error) {
    console.log(`❌ Error: ${error}`)
  }

  // Test 3: Search within Grocery department
  console.log('\n🛒 Test 3: Search for "olive oil" in department "Grocery"')
  console.log('-'.repeat(30))
  try {
    const response = await searchProducts('olive oil', { department: 'Grocery' })
    console.log(
      `✅ Found ${response.products.length} products (activeDepartment: ${response.activeDepartment || 'N/A'}, refinements: ${response.availableDepartments.length})`
    )
    if (response.products.length > 0) {
      console.log(`📍 First product: ${response.products[0].asin} - ${response.products[0].title} (${response.products[0].price || 'N/A'})`)
    }
  } catch (error) {
    console.log(`❌ Error: ${error}`)
  }

  // Test 4: Search within Weis Markets storefront
  console.log('\n🛍️  Test 4: Search for "bananas" in department "Weis Markets"')
  console.log('-'.repeat(30))
  try {
    const response = await searchProducts('bananas', { department: 'Weis Markets' })
    console.log(
      `✅ Found ${response.products.length} products (storefront: ${response.storefront}, activeDepartment: ${response.activeDepartment || 'N/A'}, refinements: ${response.availableDepartments.length})`
    )
    if (response.products.length > 0) {
      console.log(`📍 First product: ${response.products[0].asin} - ${response.products[0].title} (${response.products[0].price || 'N/A'})`)
    }
  } catch (error) {
    console.log(`❌ Error: ${error}`)
  }

  console.log('✨ Search Products tests completed!')
}

// Run the tests
testSearchProducts().catch(console.error)
