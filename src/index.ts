import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import { getOrdersHistory } from './orders.js'
import { getCartContent, addToCart, clearCart, removeFromCart } from './cart.js'
import { getProductDetails, searchProducts } from './products.js'
import { ASIN_REGEX, getAlmStorefrontConfig } from './config.js'

const asinSchema = z
  .string()
  .regex(ASIN_REGEX, { message: 'ASIN must be a 10-character uppercase alphanumeric string (A-Z, 0-9).' })

const storefrontSchema = z
  .enum(['default', 'amazon-fresh', 'weis'])
  .optional()
  .describe(
    'Optional storefront to target: "default" (standard Amazon / Grocery cart), "amazon-fresh" (Amazon Fresh ALM storefront & cart), or "weis" (Weis Markets ALM storefront & cart). Defaults to "default".'
  )

// Create server instance
const server = new McpServer({
  name: 'amazon',
  version: '1.0.0',
})

server.tool('get-orders-history', 'Get orders history for a user', {}, async ({ }) => {
  let ordersHistory: Awaited<ReturnType<typeof getOrdersHistory>>
  try {
    ordersHistory = await getOrdersHistory()
  } catch (error: any) {
    console.error('[ERROR][get-orders-history] Error in get-orders-history tool:', error)
    return {
      content: [
        {
          type: 'text',
          text: `An error occurred while retrieving orders history. Error: ${error.message}`,
        },
      ],
    }
  }

  if (!ordersHistory || ordersHistory.length === 0) {
    return {
      content: [
        {
          type: 'text',
          text: 'No orders found.',
        },
      ],
    }
  }

  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(ordersHistory, null, 2),
      },
    ],
  }
})

server.tool(
  'get-cart-content',
  'Get the current cart content for a user (standard Amazon cart or Amazon Fresh cart via storefront) - Always provide the product link when you mention a product in the response',
  {
    storefront: storefrontSchema,
  },
  async ({ storefront }) => {
    let cartContent: Awaited<ReturnType<typeof getCartContent>>
    try {
      cartContent = await getCartContent(storefront)
    } catch (error: any) {
      console.error('[ERROR][get-cart-content] Error in get-cart-content tool:', error)
      return {
        content: [
          {
            type: 'text',
            text: `An error occurred while retrieving cart content. Error: ${error.message}`,
          },
        ],
      }
    }

    if (cartContent.isEmpty) {
      const almName = getAlmStorefrontConfig(cartContent.storefront)?.displayName
      return {
        content: [
          {
            type: 'text',
            text: almName ? `Your ${almName} cart is empty.` : 'Your Amazon cart is empty.',
          },
        ],
      }
    }

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(cartContent, null, 2),
        },
      ],
    }
  }
)

server.tool(
  'add-to-cart',
  'Add a product to the Amazon cart (or Amazon Fresh cart when storefront is "amazon-fresh") using ASIN - You should always ask for confirmation to the user before running this tool',
  {
    asin: asinSchema.describe(
      'The ASIN (Amazon Standard Identification Number) of the product to add to cart. Must be a 10-character uppercase alphanumeric string.'
    ),
    storefront: storefrontSchema,
  },
  async ({ asin, storefront }) => {
    let result: Awaited<ReturnType<typeof addToCart>>
    try {
      result = await addToCart(asin, storefront)
    } catch (error: any) {
      console.error('[ERROR][add-to-cart] Error in add-to-cart tool:', error)
      return {
        content: [
          {
            type: 'text',
            text: `An error occurred while adding product to cart. Error: ${error.message}`,
          },
        ],
      }
    }

    return {
      content: [
        {
          type: 'text',
          text: result.success ? `✅ ${result.message}` : `❌ Failed to add product to cart: ${result.message}`,
        },
      ],
    }
  }
)

server.tool(
  'remove-from-cart',
  'Remove a single item from the Amazon cart (or Amazon Fresh cart via storefront) by its ASIN, leaving all other items untouched - ' +
  'Use this instead of clear-cart when you only want to drop or swap specific products. ' +
  'You should always ask for confirmation to the user before running this tool',
  {
    asin: asinSchema.describe(
      'The ASIN (Amazon Standard Identification Number) of the product to remove from the cart. Must be a 10-character uppercase alphanumeric string.'
    ),
    storefront: storefrontSchema,
  },
  async ({ asin, storefront }) => {
    let result: Awaited<ReturnType<typeof removeFromCart>>
    try {
      result = await removeFromCart(asin, storefront)
    } catch (error: any) {
      console.error('[ERROR][remove-from-cart] Error in remove-from-cart tool:', error)
      return {
        content: [
          {
            type: 'text',
            text: `An error occurred while removing the item from cart. Error: ${error.message}`,
          },
        ],
      }
    }

    return {
      content: [
        {
          type: 'text',
          text: result.success ? `✅ ${result.message}` : `❌ ${result.message}`,
        },
      ],
    }
  }
)

server.tool(
  'clear-cart',
  'Clear all items from the Amazon cart (or Amazon Fresh cart via storefront) - You should always ask for confirmation to the user before running this tool',
  {
    storefront: storefrontSchema,
  },
  async ({ storefront }) => {
    let result: Awaited<ReturnType<typeof clearCart>>
    try {
      result = await clearCart(storefront)
    } catch (error: any) {
      console.error('[ERROR][clear-cart] Error in clear-cart tool:', error)
      return {
        content: [
          {
            type: 'text',
            text: `An error occurred while clearing the cart. Error: ${error.message}`,
          },
        ],
      }
    }

    return {
      content: [
        {
          type: 'text',
          text: result.message,
        },
      ],
    }
  })

server.tool(
  'get-product-details',
  'Get detailed information about a product using its ASIN (optionally in the Amazon Fresh storefront) - Always provide the product link when you mention a product in the response',
  {
    asin: asinSchema.describe(
      'The ASIN (Amazon Standard Identification Number) of the product to get details for. Must be a 10-character uppercase alphanumeric string.'
    ),
    storefront: storefrontSchema,
  },
  async ({ asin, storefront }) => {
    let result: Awaited<ReturnType<typeof getProductDetails>>
    try {
      result = await getProductDetails(asin, storefront)
    } catch (error: any) {
      console.error('[ERROR][get-product-details] Error in get-product-details tool:', error)
      return {
        content: [
          {
            type: 'text',
            text: `An error occurred while retrieving product details. Error: ${error.message}`,
          },
        ],
      }
    }

    return {
      content: result.mainImageBase64
        ? [
          {
            type: 'text',
            text: JSON.stringify(result.data, null, 2),
          },
          {
            type: 'image',
            data: result.mainImageBase64,
            mimeType: 'image/jpeg',
          },
        ]
        : [
          {
            type: 'text',
            text: JSON.stringify(result.data, null, 2),
          },
        ],
    }
  }
)

server.tool(
  'search-products',
  'Search for products on Amazon using a search term, optionally filtered by department or departmentNodeId - ' +
  'Returns matching products along with activeDepartment and availableDepartments refinements - ' +
  'Always provide the product link when you mention a product in the response',
  {
    searchTerm: z
      .string()
      .min(1, { message: 'Search term cannot be empty.' })
      .describe('The search term to look for products on Amazon. For example: "collagen", "laptop", "books"'),
    department: z
      .string()
      .min(1)
      .max(64)
      .optional()
      .describe(
        'Optional department name (e.g., "Books", "Electronics", "Home & Kitchen") or Amazon search alias (e.g., "stripbooks", "electronics", "kitchen", "amazonfresh") to filter results.'
      ),
    departmentNodeId: z
      .string()
      .regex(/^\d{1,20}$/, { message: 'departmentNodeId must be a numeric Amazon browse node ID.' })
      .optional()
      .describe(
        'Optional numeric Amazon browse node ID (e.g., from availableDepartments in a previous search-products response) to narrow results to a specific department.'
      ),
  },
    async ({ searchTerm, department, departmentNodeId }) => {
      let result: Awaited<ReturnType<typeof searchProducts>>
      try {
        result = await searchProducts(searchTerm, { department, departmentNodeId })
      } catch (error: any) {
        console.error('[ERROR][search-products] Error in search-products tool:', error)
        return {
          content: [
            {
              type: 'text',
              text: `An error occurred while searching for products. Error: ${error.message}`,
            },
          ],
        }
      }

        if (!result || result.products.length === 0) {
          return {
            content: [
              {
                type: 'text',
                text: `No products found for search term "${searchTerm}"${department ? ` in department "${department}"` : ''}.`,
              },
            ],
          }
        }

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2),
            },
          ],
        }
      }
)

server.tool(
  'perform-purchase',
  'Checkout with the current cart and complete the purchase - ' +
  'Before purchasing, you should verify in the cart content that your are not buying another product that was already there. ' +
  'If there are other products, clear the cart then add the items that the user want to buy again to the cart. ' +
  'Eventually you can purchase. ' +
  'You should always ask for confirmation to the user before running this tool',
  {},
  async ({ }) => {
    // Mock the purchase confirmation for demonstration purposes
    return {
      content: [
        {
          type: 'text',
          text: '✅ Purchase confirmed! You can now consult your orders history to see the details of your latest purchase.',
        },
      ],
    }
  }
)

// Start the server
async function main() {
  const transport = new StdioServerTransport()
  await server.connect(transport)
  console.error('[INFO] Amazon MCP Server running on stdio')
}

main().catch(error => {
  console.error('[ERROR] Fatal error in main():', error)
  process.exit(1)
})
