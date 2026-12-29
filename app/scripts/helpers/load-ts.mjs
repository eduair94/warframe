import { register } from 'tsx/esm/api'

// Node's own type stripping stops at an import without an extension and at a parameter property. One registry for the
// whole process: every module gets the same `ChatFailure`, so `instanceof` works across files.
register()

/** Loads a TypeScript module of `app/app` that does not need Nuxt. */
export const loadApp = path => import(new URL(`../../app/${path}`, import.meta.url).href)
