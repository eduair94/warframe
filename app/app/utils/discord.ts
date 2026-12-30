/** The Discord server of the site. Public ids: nothing here is a secret. Shared by the site and the API. */
export const DISCORD = {
  /** Empty while there is no server: the site does not offer it and the bot gives no roles. */
  guild: '',
  invite: '',
  roles: {
    /** Connected the account of the site. */
    linked: '',
    /** By the payment, in US dollars, that still has time left. */
    supporters: { 5: '', 10: '', 20: '' } as Record<number, string>,
  },
  channels: { highlights: '' },
}

/** The roles for who supports the site, with the colour each has in the server. */
export const SUPPORTERS = [
  { amount: 5, name: 'Meso', color: '#cd8b62' },
  { amount: 10, name: 'Neo', color: '#c3cbdc' },
  { amount: 20, name: 'Axi', color: '#f0c75e' },
] as const

/** The address that `/link` gives: the token is in the fragment, which never reaches a server nor its logs. */
export const DISCORD_LINK_HASH = 'discord='
/** Where the browser keeps it until it is used. */
export const DISCORD_LINK_STORE = 'discord-link'

/** Whether a token of `/link` still works. It is a signature of 22 characters and then the time it ends, in base 36. */
export const linkTokenWorks = (token: string, now = Date.now()): boolean =>
  parseInt(token.slice(22).split('.')[0] ?? '', 36) * 1000 > now
