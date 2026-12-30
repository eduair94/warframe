import type { WarframeItem } from '~/stores/items'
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
function withOpeningNames(translations: Record<string, any>, rows: WarframeItem[]) {
  const maps: Record<string, NameMap> = { ...translations.maps }
  const loaded = { ...translations.loaded }
  for (const key of Object.keys(maps).filter((name) => name.startsWith('items:'))) {
    const names = maps[key]!
    maps[key] = Object.fromEntries(rows.flatMap(({ url_name: slug }) => (slug && names[slug] ? [[slug, names[slug]]] : [])))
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
      nuxtApp.payload.pinia = {
        ...pinia,
        items: { ...pinia.items, items: [], opening: null },
        ...(opening && pinia.translations && { translations: withOpeningNames(pinia.translations, opening.items) }),
      }
    },
  },
})
