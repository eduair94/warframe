# Tenno Ledger
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-eduair94-warframe-05750c99/badge.svg)](https://www.tensorblock.co/mcp/servers/github-eduair94-warframe-05750c99)


Warframe trading analytics for Claude, from [tennoledger.com](https://tennoledger.com): how prices move, what relics and
sets are worth, what rivens of a weapon cost, where things drop, and price alerts.

It is a fan-made tool. It is not affiliated with Digital Extremes or warframe.market, and it serves its own analytics:
it is not a warframe.market API or proxy.

## Install

```text
/plugin marketplace add eduair94/warframe
/plugin install tenno-ledger@tenno-ledger
```

In any other client, add the remote MCP server `https://warframe.digitalshopuy.com/mcp` (Streamable HTTP). More ways:
<https://tennoledger.com/developers>.

## What it holds

- A remote MCP server with 22 tools that only read. With a key there are also tools for your own price alerts and vault.
- A skill, `tenno-ledger-connector`, that says which tool answers what and how to read the numbers.

It has no scripts and no hooks.

## Key

Optional. Without one there are 40 tool calls a day. A free account at <https://tennoledger.com/developers> gives a key
with 5,000 a day. Leave the field empty to try it first.

## Examples

- "Which relics are worth opening tonight?"
- "Is Ash Prime Set going up or down this month? Is it cheaper by parts?"
- "Tell me when it drops under 50 platinum." (needs a key that may change alerts)

## Data handling

The arguments of each tool call, and your key if you set one, go to `warframe.digitalshopuy.com`, behind Cloudflare. Calls
are counted by IP address or account in memory, to limit abuse. We keep a fingerprint of the key, never the key. Alerts
that you create are kept in your account until you delete them.

[Privacy policy](https://tennoledger.com/privacy). [Terms](https://tennoledger.com/terms). Support: warframe@digitalshopuy.com

## License

MIT for this plugin. See [LICENSE](LICENSE).
