# Amazon MCP Server

This server allows you to interact with Amazon's services using the MCP (Model Context Protocol) framework. This lets you use your Amazon account through ChatGPT or Claude AI interfaces.

## Features

- **Product search**: Search for products on Amazon, optionally filtered by department (including Amazon Fresh and Weis Markets ALM storefront scoping) or browse node ID, with `storefront`, `activeDepartment`, and `availableDepartments` returned
- **Product details**: Retrieve detailed information about a specific product on Amazon (standard, Amazon Fresh, or Weis Markets storefront), including its department and category breadcrumbs
- **Cart management**: View, add, remove, or clear items in your standard Amazon cart, Amazon Fresh cart, or Weis Markets cart (`storefront: "default" | "amazon-fresh" | "weis"`)
- **Ordering**: Place orders (fake for demonstration purposes)
- **Orders history**: Retrieve your recent Amazon orders details

## Demo

Simple demo, showcasing a quick product search and purchase.

![Demo GIF video](./demo.gif)

## Full Demo

Another more complex demo with products search, leveraging Claude AI recommendations to compare and make a decision, then purchase.

It showcases how natural and powerful the Amazon MCP integration could be inside a conversation

Video: https://www.youtube.com/watch?v=xas2CLkJDYg

## Install

Install dependencies

```sh
npm install -D
```

Build the project

```sh
npm run build
```

## Claude Desktop Integration

Create or update `~/Library/Application Support/Claude/claude_desktop_config.json` with the path to the MCP server.

```json
{
  "mcpServers": {
    "amazon": {
      "command": "node",
      "args": ["/Users/admin/dev/mcp-server-amazon/build/index.js"]
    }
  }
}
```

Restart the Claude Desktop app to apply the changes. You should now see the Amazon MCP server listed in the Claude Desktop app.

## Connecting to an External Chrome Instance (macOS Sandbox Workaround)

Some MCP clients run stdio servers inside a macOS Seatbelt sandbox that blocks Chrome from launching child processes (`bootstrap_check_in ... Permission denied (1100)` or `sandbox_extension_issue_file_to_process ... Operation not permitted`).

To run Chrome outside the MCP client's sandbox while keeping Chrome's own OS sandbox and Same-Origin Policy enabled:

1. Start Chrome from your terminal bound to `127.0.0.1` with a dedicated profile directory:
   ```sh
   "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
     --headless=new \
     --remote-debugging-port=9222 \
     --remote-debugging-address=127.0.0.1 \
     --user-data-dir="$HOME/.config/mcp-server-amazon/chrome-profile"
   ```
2. Set `PUPPETEER_BROWSER_URL` in your MCP client configuration (only loopback addresses `127.0.0.1`, `localhost`, or `[::1]` are accepted):
   ```json
   {
     "mcpServers": {
       "amazon": {
         "command": "node",
         "args": ["/path/to/mcp-server-amazon/build/index.js"],
         "env": {
           "PUPPETEER_BROWSER_URL": "http://127.0.0.1:9222"
         }
       }
     }
   }
   ```

When `PUPPETEER_BROWSER_URL` is set, the server connects to the external Chrome instance, opens a tab per request, closes only that tab, and disconnects without closing your browser process.

|                                  |                                    |
| :------------------------------: | :--------------------------------: |
| ![screenshot](./screenshot.webp) | ![screenshot2](./screenshot2.webp) |

## Troubleshooting

The MCP server logs its output to a file. If you encounter any issues, you can check the log file for more information.

See `~/Library/Logs/Claude/mcp-server-amazon.log`

## License

[The MIT license](./LICENSE)
