/**
 * Whether the page is a copy running on somebody's machine or network. Pure and
 * import-free so `node --test` can load it. A list of what is local, not of what is
 * live: a new public address of the site is measured without touching this.
 */
export function isLocalCopy(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$|\.$/g, '')
  if (host.includes(':')) return /^(?:::1$|fe[89ab]|f[cd])/.test(host)
  return !host.includes('.') || host === '0.0.0.0'
    || /\.(?:localhost|local|lan|internal|test)$/.test(host)
    || /^(?:127|10)(?:\.\d{1,3}){3}$/.test(host)
    || /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])(?:\.\d{1,3}){2}$/.test(host) // Tailscale
    || /^169\.254(?:\.\d{1,3}){2}$/.test(host)
    || /^192\.168(?:\.\d{1,3}){2}$/.test(host)
    || /^172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}$/.test(host)
}
