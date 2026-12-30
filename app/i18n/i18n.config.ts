/**
 * Runtime vue-i18n options.
 *
 * The message dictionaries are NOT here any more. This file used to import
 * `translations.ts` plus every `i18n/messages/*.ts` module and merge them into
 * one `messages` object — and since each of those modules carries all thirteen
 * locales inline, the merged result (1.7 MB of source) was bundled into the
 * CLIENT ENTRY CHUNK. Every visitor downloaded the German, Korean, Japanese,
 * Ukrainian … translations in order to read the site in one language: a 1.37 MB
 * entry script, and the largest single contributor to blocking time.
 *
 * Messages are now generated per locale by `scripts/build-locales.mts` into
 * `i18n/locales/<code>.json` and lazy-loaded by @nuxtjs/i18n (see `i18n.lazy` /
 * `i18n.langDir` in nuxt.config.ts), so a visitor loads one language (~97 KB).
 * The per-page `i18n/messages/*.ts` modules remain the source of truth — the
 * generator is wired into `prebuild`/`predev`, and `npm run i18n:check` still
 * reads them directly.
 *
 * Vuetify's own `$vuetify.*` UI strings are merged into each generated file, so
 * the Vuetify-via-vue-i18n wiring still resolves data-table sort labels,
 * no-data text, pagination and friends.
 */
/** Russian, Ukrainian and Polish count in three forms: "1 мод | 2 мода | 5 модов". A text with two keeps the usual rule. */
function slavicForm(oneAlsoIn21: boolean) {
  return (count: number, forms: number): number => {
    if (forms < 3) return count === 1 ? 0 : forms - 1
    const n = Math.abs(count)
    const unit = n % 10
    const teen = n % 100 >= 11 && n % 100 <= 14
    if (n === 1 || (oneAlsoIn21 && unit === 1 && !teen)) return 0
    return unit >= 2 && unit <= 4 && !teen ? 1 : 2
  }
}

export default defineI18nConfig(() => ({
  legacy: false,
  // Each generated locale file is COMPLETE — English is layered underneath the
  // locale's own strings at generation time — so there is nothing left for a
  // runtime fallback to find. Pointing this at 'en' would only make the lazy
  // loader fetch the English dictionary alongside every other language.
  fallbackLocale: false,
  pluralRules: { ru: slavicForm(true), uk: slavicForm(true), pl: slavicForm(false) },
}))
