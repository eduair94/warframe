/**
 * Name of an item tag of warframe.market ("arcane_enhancement") in the visitor's language. A tag without a translation
 * is a proper name (a Warframe, a weapon) and only gets its capitals.
 */
export function useItemTag() {
  const { t, te } = useI18n()

  const tagName = (tag: string | null | undefined): string => {
    if (!tag) return ''
    const key = `itemTags.${tag}`
    if (te(key)) return t(key)
    return tag
      .split('_')
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ')
  }

  return { tagName }
}
