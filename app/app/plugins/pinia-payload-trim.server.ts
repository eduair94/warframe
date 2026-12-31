import type { NameMap } from '~/stores/translations'

/**
 * Keeps the item catalogue out of the Pinia hydration payload.
 *
 * @pinia/nuxt serialises the whole store tree into the HTML document on
 * `app:rendered` so the client can restore it. The items store holds the full
 * ~3 800-item catalogue, so every document carried it a SECOND time — once as
 * the packed `app-items` async-data payload, once again expanded inside
 * `payload.pinia`. That doubled the biggest thing on the page.
 *
 * It is pure duplication: app.vue's setup runs on the client too, and it fills
 * the store from the packed payload (`unpackCatalogue`) before any page
 * component renders. So the serialised copy is never the source of truth — it
 * is only weight.
 *
 * This plugin is server-only and runs after @pinia/nuxt's own `app:rendered`
 * hook, replacing the catalogue with an empty array in the payload copy. The
 * live store is left untouched (a shallow clone is written to the payload), and
 * every other store still hydrates normally.
 *
 * A page that opens with its first rows takes only the names of those rows: the
 * dictionary of a language is another 60 KB. It travels marked as not loaded, so
 * whoever asks for it next (app.vue, once the page is up) brings all of it.
 */
/** Every item named in the answers a page asked for, in plain rows or in those of packAnalytics. */
function collectSlugs(value: any, found: Set<string>) {
  if (!value || typeof value !== 'object') return
  if (typeof value.url_name === 'string') found.add(value.url_name)
  const column = Array.isArray(value.fields) ? value.fields.indexOf('url_name') : -1
  if (column >= 0) for (const row of value.rows) found.add(row[column])
  else for (const child of Object.values(value)) collectSlugs(child, found)
}

function withOpeningNames(translations: Record<string, any>, slugs: Set<string>) {
  const maps: Record<string, NameMap> = { ...translations.maps }
  const loaded = { ...translations.loaded }
  for (const key of Object.keys(maps).filter((name) => name.startsWith('items:'))) {
    const names = maps[key]!
    const kept = Object.entries(names).filter(([slug]) => slugs.has(slug))
    // A page that lists most of the market keeps the dictionary, or the browser would download it again.
    if (kept.length > Object.keys(names).length / 2) continue
    maps[key] = Object.fromEntries(kept)
    delete loaded[key]
  }
  return { ...translations, maps, loaded }
}

export default defineNuxtPlugin({
  name: 'pinia-payload-trim',
  enforce: 'post',
  hooks: {
    'app:rendered'() {
      const nuxtApp = useNuxtApp()
      const pinia = nuxtApp.payload.pinia as Record<string, any> | undefined
      const opening = pinia?.items?.opening
      if (!pinia || (!opening && !pinia.items?.items?.length)) return
      const slugs = new Set<string>()
      if (opening) collectSlugs([opening.items, nuxtApp.payload.data], slugs)
      nuxtApp.payload.pinia = {
        ...pinia,
        items: { ...pinia.items, items: [], opening: null },
        ...(opening && pinia.translations && { translations: withOpeningNames(pinia.translations, slugs) }),
      }
    },
  },
})
