/**
 * The last step of every answer: links become absolute, and what goes to a model is cut to fit without breaking the
 * JSON and saying what is missing.
 */
type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

/** `page: "/set/ash_prime_set"` becomes `pageUrl` with the origin of the site. */
export function withPageUrls(value: unknown, site: string): unknown {
  if (Array.isArray(value)) return value.map((one) => withPageUrls(one, site));
  if (!isObject(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, one]) =>
      key === "page" && typeof one === "string" ? ["pageUrl", site + one] : [key, withPageUrls(one, site)]
    )
  );
}

export const DEFAULT_MAX_CHARS = 24_000;
export const MIN_MAX_CHARS = 2_000;

function longestList(value: unknown): unknown[] | null {
  if (Array.isArray(value)) {
    const inner = value.map(longestList).filter((one): one is unknown[] => !!one);
    return [value, ...inner].reduce((best, one) => (JSON.stringify(one).length > JSON.stringify(best).length ? one : best));
  }
  if (!isObject(value)) return null;
  const lists = Object.values(value)
    .map(longestList)
    .filter((one): one is unknown[] => !!one);
  return lists.length ? lists.reduce((best, one) => (JSON.stringify(one).length > JSON.stringify(best).length ? one : best)) : null;
}

/** JSON of at most `maxChars`. The longest list gives up its last half until it fits. */
export function toModelText(value: unknown, maxChars = DEFAULT_MAX_CHARS): string {
  const max = Math.min(DEFAULT_MAX_CHARS, Math.max(MIN_MAX_CHARS, Math.floor(maxChars) || DEFAULT_MAX_CHARS));
  let text = JSON.stringify(value);
  if (text.length <= max) return text;
  const copy = JSON.parse(text);
  let removed = 0;
  while (text.length > max - 120) {
    const list = longestList(copy);
    if (!list || list.length < 2) break;
    removed += list.length - Math.ceil(list.length / 2);
    list.length = Math.ceil(list.length / 2);
    text = JSON.stringify(copy);
  }
  if (removed && isObject(copy))
    text = JSON.stringify({
      ...copy,
      shortened: `${removed} entries left out to fit. Ask for less with limit, or for the next ones with offset.`,
    });
  if (text.length <= max) return text;
  // One long text, such as a part of a guide.
  return JSON.stringify({ shortened: "Cut to fit.", text: text.slice(0, max - 200) });
}
