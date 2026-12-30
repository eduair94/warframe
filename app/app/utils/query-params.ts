/**
 * One option of an address (`?sort=eff`), read for the page. Undefined when the page cannot use it, so its own default
 * stays: a shared link can be old, cut or made by hand. `choices`: what a word may be; without them any text goes.
 */
export function queryOption(
  raw: string, type: 'str' | 'num' | 'bool' | 'csv', choices?: readonly string[],
): string | number | boolean | string[] | null | undefined {
  if (type === 'bool') return raw === '1' || raw === 'true'
  if (type === 'csv') return raw.split(',').filter(value => value && (!choices || choices.includes(value)))
  if (type === 'num') return raw === '' ? null : Number.isFinite(Number(raw)) ? Number(raw) : undefined
  return !choices || choices.includes(raw) ? raw : undefined
}
