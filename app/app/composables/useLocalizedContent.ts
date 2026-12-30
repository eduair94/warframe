import type { Creator } from '~/data/creators'
import type { ToolResearch } from '~/data/toolResearch'
import type { FarmTarget, FarmKind } from '~/data/guides/farmIndex'

// Lazy loaders for every generated content-locale override.
const researchOverrides = import.meta.glob('../data/tools.research.locales/*.json')
const creatorOverrides = import.meta.glob('../data/creators.locales/*.json')
const farmOverrides = import.meta.glob('../data/farmIndex.locales/*.json')

async function pick<T>(overrides: Record<string, () => Promise<unknown>>, rel: string, fallback: T): Promise<T> {
  const { locale } = useI18n()
  const loc = locale.value
  if (!loc || loc === 'en') return fallback
  const loader = overrides[rel.replace('<loc>', loc)]
  if (!loader) return fallback
  try {
    const mod = (await loader()) as { default?: T } & T
    return (mod.default ?? mod) as T
  } catch {
    return fallback
  }
}

/** Localized per-tool research map (slug → ToolResearch). A tool that is not translated yet stays in English. */
export async function useLocalizedResearch(en: Record<string, ToolResearch>) {
  return { ...en, ...(await pick(researchOverrides, '../data/tools.research.locales/<loc>.json', en)) }
}

/** Localized creators array (translated blurbs), English fallback. */
export function useLocalizedCreators(en: Creator[]) {
  return pick(creatorOverrides, '../data/creators.locales/<loc>.json', en)
}

/**
 * Localized farm index ({ targets, kinds }). Only the texts are translated, each stored under its English text:
 * aliases and links always come from the English index, so a translation cannot send a visitor to an old
 * guide, and a text that changed is shown in English until scripts/translate-farm-index.mjs runs again.
 */
export async function useLocalizedFarmIndex(en: { targets: FarmTarget[]; kinds: Record<FarmKind, string> }) {
  const { texts } = await pick<{ texts: Record<string, string> }>(farmOverrides, '../data/farmIndex.locales/<loc>.json', { texts: {} })
  const translated = (text: string) => texts[text] ?? text
  return {
    // The English name stays searchable next to the translated one.
    targets: en.targets.map((target) => ({
      ...target, name: translated(target.name), hint: translated(target.hint), aliases: [...(target.aliases ?? []), target.name],
    })),
    kinds: Object.fromEntries(Object.entries(en.kinds).map(([kind, label]) => [kind, translated(label)])) as Record<FarmKind, string>,
  }
}
