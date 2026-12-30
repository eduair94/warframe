/**
 * True when the text (already in lower case) holds every word of the query, in any order. A word of six letters or
 * more also matches without its last one: "платина" finds "платину", "platino" finds "platinum".
 */
export function hasEveryWord(text: string, query: string): boolean {
  return query.trim().toLowerCase().split(/\s+/)
    .every((word) => text.includes(word.length > 5 ? word.slice(0, -1) : word))
}
