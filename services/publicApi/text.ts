/** Lower case, no accents, only letters and digits: how names are compared. */
export const words = (text: string): string[] =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

export const plain = (text: string): string => words(text).join(" ");

/**
 * How well a name answers what was typed: 0 = not at all. Every typed word must start a word of the name, so
 * "ash prime sys" finds "Ash Prime Systems Blueprint". The exact name wins, then the shortest one.
 */
export function matchScore(name: string, wanted: string[]): number {
  if (!wanted.length) return 0;
  const parts = words(name);
  if (!wanted.every((word) => parts.some((part) => part.startsWith(word)))) return 0;
  const joined = parts.join(" ");
  const typed = wanted.join(" ");
  if (joined === typed) return 100;
  return (joined.startsWith(typed) ? 60 : 30) - Math.min(parts.length - wanted.length, 20);
}
