/**
 * Runs the clock of every "updated X ago" and of the freshness notice. Called once, by the app root: it goes on
 * between pages. Nuxt serializes it with the page, so hydration makes the same decisions as the server.
 */
export function useMarketClock() {
  const clock = useState<number>('market-freshness-clock', () => Date.now())
  let timer: ReturnType<typeof setInterval> | undefined
  onMounted(() => {
    clock.value = Date.now()
    timer = setInterval(() => { clock.value = Date.now() }, 60_000)
  })
  onBeforeUnmount(() => clearInterval(timer))
  return clock
}
