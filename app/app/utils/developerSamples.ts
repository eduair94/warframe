/** The code that /developers shows. Pure, so a test runs the signature check against the one the API makes. */
const KEY = 'YOUR_KEY'

export type ConnectApp = 'claudeCode' | 'claude' | 'chatgpt' | 'codex' | 'vscode' | 'editors'

/** How each AI app connects to the MCP server. The keys are texts of `developers.connect`. */
export function connectSamples(api: string): { key: ConnectApp, name: string, code: string }[] {
  const mcp = `${api}/mcp`
  const server = { 'tenno-ledger': { type: 'http', url: mcp, headers: { Authorization: `Bearer ${KEY}` } } }
  return [
    {
      key: 'claudeCode',
      name: 'Claude Code',
      code: `/plugin marketplace add eduair94/warframe\n/plugin install tenno-ledger@tenno-ledger\n\n# MCP only:\nclaude mcp add --transport http tenno-ledger ${mcp} \\\n  --header "Authorization: Bearer ${KEY}"`,
    },
    { key: 'claude', name: 'Claude', code: `${mcp}?key=${KEY}` },
    { key: 'chatgpt', name: 'ChatGPT', code: `${mcp}?key=${KEY}` },
    {
      key: 'codex',
      name: 'Codex',
      code: `codex mcp add tenno-ledger --url ${mcp} \\\n  --bearer-token-env-var TENNO_LEDGER_API_KEY\n\n# Skill, also for Gemini CLI, Cursor and Copilot:\nnpx skills add eduair94/warframe`,
    },
    // The same server under two names: VS Code reads `servers`, the others `mcpServers`.
    { key: 'vscode', name: 'VS Code', code: JSON.stringify({ servers: server }, null, 2) },
    { key: 'editors', name: 'Cursor, Gemini CLI', code: JSON.stringify({ mcpServers: server }, null, 2) },
  ]
}

export const WEBHOOK_BODY = `{
  "id": "evt_4kXbT0…",
  "type": "price_alert",
  "createdAt": "2026-12-29T18:20:00.000Z",
  "item": {
    "slug": "ash_prime_set",
    "name": "Ash Prime Set",
    "pageUrl": "https://…/set/ash_prime_set"
  },
  "alert": { "kind": "below", "target": 50 },
  "price": 45,
  "message": "…"
}`

export const WEBHOOK_CHECK = `import { createHmac, timingSafeEqual } from 'node:crypto'

// rawBody: the exact text received, before JSON.parse
export function isFromUs(rawBody, header, secret) {
  const [, time, sent] = /^t=(\\d+),v1=([0-9a-f]{64})$/.exec(header) ?? []
  if (!time || Math.abs(Date.now() / 1000 - time) > 300) return false
  const own = createHmac('sha256', secret).update(\`\${time}.\${rawBody}\`).digest('hex')
  return timingSafeEqual(Buffer.from(own), Buffer.from(sent))
}
// header: request.headers['x-tenno-signature']`
