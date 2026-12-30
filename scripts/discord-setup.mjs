#!/usr/bin/env node
// Builds the Discord server of the site: roles, channels, rules, moderation, icon and invite.
//
//   DISCORD_BOT_TOKEN=... node scripts/discord-setup.mjs <guild id>
//
// Safe to run again: what already exists, by name, is brought to what is written here, and nothing else is touched or
// deleted. It ends with the ids for app/app/utils/discord.ts. The bot needs Administrator only while this runs;
// afterwards its role is left with: Manage Roles, View Channels, Send Messages, Embed Links.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const GUILD = process.argv[2]
const TOKEN = process.env.DISCORD_BOT_TOKEN
if (!/^\d{17,20}$/.test(GUILD ?? '') || !TOKEN) {
  console.error('usage: DISCORD_BOT_TOKEN=... node scripts/discord-setup.mjs <guild id>')
  process.exit(1)
}

async function api(method, path, body) {
  for (;;) {
    const res = await fetch(`https://discord.com/api/v10${path}`, {
      method,
      headers: {
        Authorization: `Bot ${TOKEN}`,
        'Content-Type': 'application/json',
        'User-Agent': 'DiscordBot (https://tennoledger.com, 1.0)',
      },
      body: body && JSON.stringify(body),
    })
    const data = res.status === 204 ? null : await res.json()
    if (res.status === 429) {
      await new Promise((resolve) => setTimeout(resolve, data.retry_after * 1000 + 250))
      continue
    }
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(data).slice(0, 600)}`)
    return data
  }
}

// --- roles, the highest first -----------------------------------------------
const ROLES = [
  { key: 20, name: 'Axi', color: 0xf0c75e, hoist: true },
  { key: 10, name: 'Neo', color: 0xc3cbdc, hoist: true },
  { key: 5, name: 'Meso', color: 0xcd8b62, hoist: true },
  { key: 'hunter', name: 'Bug Hunter', color: 0xd98a8a, hoist: false },
  { key: 'linked', name: 'Tenno', color: 0x35d6d0, hoist: false },
]
const SUPPORTER_KEYS = [5, 10, 20]

const bit = (...at) => String(at.reduce((sum, one) => sum | (1n << BigInt(one)), 0n))
const VIEW = 10
const SEND = 11
const EMBED = 14
const CONNECT = 20
const THREADS = [35, 36, 38]

const me = await api('GET', '/users/@me')
const current = await api('GET', `/guilds/${GUILD}/roles`)
const roles = {}
for (const { key, ...wanted } of ROLES) {
  const body = { ...wanted, permissions: '0', mentionable: false }
  const found = current.find((role) => role.name === wanted.name && !role.managed)
  roles[key] = (await api(found ? 'PATCH' : 'POST', `/guilds/${GUILD}/roles${found ? `/${found.id}` : ''}`, body)).id
}
const placed = await api('GET', `/guilds/${GUILD}/roles`)
const own = placed.find((role) => role.tags?.bot_id === me.id)
if (!own || placed.some((role) => Object.values(roles).includes(role.id) && role.position >= own.position)) {
  throw new Error('The role of the bot must be above the ones it gives, or it cannot give the roles. Drag it to the top in Server settings, Roles.')
}
await api(
  'PATCH',
  `/guilds/${GUILD}/roles`,
  [...ROLES].reverse().map(({ key }, index) => ({ id: roles[key], position: index + 1 })),
)

// --- channels ---------------------------------------------------------------
const TEXT = 0
const VOICE = 2
const CATEGORY = 4
const NEWS = 5
const botAllowed = { id: me.id, type: 1, allow: bit(VIEW, SEND, EMBED), deny: '0' }
/** Everybody reads, only the bot and the team write. */
const readOnly = [{ id: GUILD, type: 0, allow: '0', deny: bit(SEND, ...THREADS) }, botAllowed]
const supportersOnly = [
  { id: GUILD, type: 0, allow: '0', deny: bit(VIEW, CONNECT) },
  ...SUPPORTER_KEYS.map((key) => ({ id: roles[key], type: 0, allow: bit(VIEW, SEND, CONNECT), deny: '0' })),
  botAllowed,
]
const teamOnly = [{ id: GUILD, type: 0, allow: '0', deny: bit(VIEW) }, botAllowed]

const LAYOUT = [
  ['Start here', [
    ['welcome', TEXT, 'What this server is, its rules and its roles.', readOnly],
    ['announcements', NEWS, 'News of the site.', readOnly],
    ['highlights', TEXT, 'Once a day: what rose, what fell and which relics to open.', readOnly],
  ]],
  ['Market', [
    ['general', TEXT, 'Anything about Warframe.'],
    ['price-check', TEXT, 'Write /price, /relic, /set, /riven, /drops or /today here.'],
    ['trading', TEXT, 'Buy, sell and trade in-game items for platinum. No real money.'],
    ['relics-and-farming', TEXT, 'Relic groups, routes and drops.'],
  ]],
  ['The site', [
    ['suggestions', TEXT, 'What would make tennoledger.com better?'],
    ['bugs', TEXT, 'What broke, on which page, and what you expected.'],
    ['api-and-mcp', TEXT, 'The API, the MCP server and the skill: tennoledger.com/developers'],
  ]],
  ['Languages', [
    ['español', TEXT, 'Todo sobre Warframe, en español.'],
    ['português', TEXT, 'Tudo sobre Warframe, em português.'],
    ['other-languages', TEXT, 'Any other language is welcome.'],
  ]],
  ['Supporters', [
    ['supporters-lounge', TEXT, 'For who keeps the site running. Thank you.', supportersOnly],
    ['Supporters', VOICE, null, supportersOnly],
  ], supportersOnly],
  ['Voice', [['Relic run', VOICE, null], ['Trade chat', VOICE, null]]],
  ['Team', [['team-updates', TEXT, 'Notices of Discord for the team.', teamOnly]], teamOnly],
]

const guild = await api('GET', `/guilds/${GUILD}`)
const community = guild.features.includes('COMMUNITY')
const existing = await api('GET', `/guilds/${GUILD}/channels`)
const channels = {}
/** An announcement channel exists only in a community server: it starts as text and changes at the end. */
async function channel(name, type, topic, overwrites, parent, position) {
  const sameKind = (one) => one.type === type || (type === NEWS && one.type === TEXT)
  const found = existing.find((one) => one.name === name && sameKind(one))
  const body = {
    name,
    position,
    permission_overwrites: overwrites ?? [],
    ...(topic ? { topic } : {}),
    ...(parent ? { parent_id: parent } : {}),
  }
  const made = found
    ? await api('PATCH', `/channels/${found.id}`, body)
    : await api('POST', `/guilds/${GUILD}/channels`, { ...body, type: type === NEWS && !community ? TEXT : type })
  return made.id
}
for (const [index, [category, inside, overwrites]] of LAYOUT.entries()) {
  const parent = await channel(category, CATEGORY, null, overwrites, null, index)
  for (const [position, [name, type, topic, own]] of inside.entries()) {
    channels[`${name}${type === VOICE ? ':voice' : ''}`] = await channel(name, type, topic, own, parent, position)
  }
}

// --- the server itself --------------------------------------------------------
const icon = readFileSync(fileURLToPath(new URL('../app/public/maskable-icon-512x512.png', import.meta.url))).toString('base64')
await api('PATCH', `/guilds/${GUILD}`, {
  icon: `data:image/png;base64,${icon}`,
  verification_level: 2,
  explicit_content_filter: 2,
  default_message_notifications: 1,
  system_channel_id: channels.general,
  rules_channel_id: channels.welcome,
  public_updates_channel_id: channels['team-updates'],
  preferred_locale: 'en-US',
  description: 'Warframe market prices, relic values and trading. The community of tennoledger.com.',
  features: [...new Set([...guild.features, 'COMMUNITY'])],
})
await api('PATCH', `/channels/${channels.announcements}`, { type: NEWS })

// --- moderation without a person ------------------------------------------------
const block = [{ type: 1, metadata: { custom_message: 'This message breaks the rules of the server.' } }]
const alertTeam = { type: 2, metadata: { channel_id: channels['team-updates'] } }
const RULES = [
  { name: 'Spam', trigger_type: 3, actions: [...block, alertTeam] },
  { name: 'Slurs and sexual content', trigger_type: 4, trigger_metadata: { presets: [2, 3] }, actions: block },
  { name: 'Mass mentions', trigger_type: 5, trigger_metadata: { mention_total_limit: 6 }, actions: [...block, alertTeam] },
  {
    name: 'Invites, scams and real money',
    trigger_type: 1,
    trigger_metadata: {
      regex_patterns: ['discord(?:app)?\\.(?:gg|com/invite)/\\w+', '(?:free|gift)\\s+nitro', '(?:sell|buy)(?:ing)?\\s+(?:plat|platinum|account)s?\\s+(?:for|via)\\s+(?:paypal|usd|crypto|cash)'],
    },
    actions: [...block, alertTeam],
  },
]
const moderation = await api('GET', `/guilds/${GUILD}/auto-moderation/rules`)
for (const rule of RULES) {
  // Discord allows one rule of each of these kinds, whatever its name.
  const found = moderation.find((one) => one.name === rule.name || (rule.trigger_type !== 1 && one.trigger_type === rule.trigger_type))
  const { trigger_type: _fixed, ...changes } = rule
  await api(
    found ? 'PATCH' : 'POST',
    `/guilds/${GUILD}/auto-moderation/rules${found ? `/${found.id}` : ''}`,
    found ? { ...changes, enabled: true } : { ...rule, event_type: 1, enabled: true },
  )
}

// --- messages of the bot ----------------------------------------------------------
const at = (name) => `<#${channels[name]}>`
const role = (key) => `<@&${roles[key]}>`
const WELCOME = [
  {
    title: 'Welcome, Tenno',
    url: 'https://tennoledger.com',
    color: 0xc9a84c,
    description: [
      'The community of **[Tenno Ledger](https://tennoledger.com)**: prices, relic values, sets, rivens and drops of Warframe, computed from the market and free to use.',
      '',
      `Ask for a price in ${at('price-check')} with **/price**, trade in ${at('trading')}, and see what moves each day in ${at('highlights')}.`,
      `En español: ${at('español')} · Em português: ${at('português')}`,
    ].join('\n'),
  },
  {
    title: 'Rules',
    color: 0x35d6d0,
    description: [
      '1. Be kind. No insults, hate or harassment.',
      '2. Trades are in-game items for platinum. No real money, no accounts, no boosting.',
      '3. No cheats, bots for the game or exploits.',
      '4. No spam, invites or advertising.',
      '5. Never share passwords. Nobody of the team will ask you for one.',
    ].join('\n'),
  },
  {
    title: 'Roles',
    color: 0xf0c75e,
    description: [
      `${role('linked')} connect your account of the site: write **/link**`,
      `${role(5)} ${role(10)} ${role(20)} thanks for supporting the site with US$5, US$10 or US$20. Your name stands out and ${at('supporters-lounge')} opens. They last as long as your paid period, and the role comes by itself.`,
      `${role('hunter')} you reported a bug that we fixed`,
      '',
      'Roles are a thank-you: every tool of the site stays free for everybody.',
    ].join('\n'),
    footer: { text: 'A project of fans. Not affiliated with Digital Extremes or warframe.market.' },
  },
]
/** The message of the bot in a channel, written once and then kept up to date. */
async function post(name, message) {
  const old = (await api('GET', `/channels/${channels[name]}/messages?limit=50`)).find((one) => one.author.id === me.id)
  const body = { ...message, allowed_mentions: { parse: [] } }
  await api(old ? 'PATCH' : 'POST', `/channels/${channels[name]}/messages${old ? `/${old.id}` : ''}`, body)
}
await post('welcome', { embeds: WELCOME })

const invites = await api('GET', `/guilds/${GUILD}/invites`)
const invite =
  invites.find((one) => one.inviter?.id === me.id && one.max_age === 0) ??
  (await api('POST', `/channels/${channels.welcome}/invites`, { max_age: 0, max_uses: 0, unique: true }))

console.log(
  JSON.stringify(
    {
      guild: GUILD,
      invite: `https://discord.gg/${invite.code}`,
      roles: { linked: roles.linked, supporters: Object.fromEntries(SUPPORTER_KEYS.map((key) => [key, roles[key]])) },
      channels: { highlights: channels.highlights },
    },
    null,
    2,
  ),
)
