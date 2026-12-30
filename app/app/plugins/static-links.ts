import type { RouteLocationNormalizedLoaded, RouteLocationRaw, Router } from 'vue-router'

type Resolve = (to: RouteLocationRaw, from?: RouteLocationNormalizedLoaded) => ReturnType<Router['resolve']>

/** Fixed address -> route name. The same for every visitor, so it is made once. */
let names: Map<string, string | symbol> | undefined

// A route with a parameter keeps the router's own way. The first route of an address is the one the router takes.
const fixedRoutes = (router: Pick<Router, 'getRoutes'>) => new Map(router.getRoutes().reverse()
  .flatMap(({ path, name, aliasOf }) => (name && !aliasOf && /^\/[\w/-]*$/.test(path) ? [[path, name] as const] : [])))

/**
 * The router finds an address by trying its patterns one by one: 850 of them (65 pages in 13 languages), for each of
 * the 70 links of the menu and the footer, three times. That was a fifth of the time the server spent on a page.
 * By its name a route is found at once, and it is the same route.
 */
export default defineNuxtPlugin(() => {
  const router = useRouter()
  const resolve = router.resolve.bind(router) as Resolve
  const known = names ??= fixedRoutes(router)
  const byName: Resolve = (to, from) => {
    if (typeof to === 'string') {
      const name = known.get(to)
      return resolve(name === undefined ? to : { name }, from)
    }
    const name = 'path' in to && to.path && !('name' in to && to.name) ? known.get(to.path) : undefined
    return resolve(name === undefined ? to : { query: to.query, hash: to.hash, name }, from)
  }
  router.resolve = byName as Router['resolve']
})
