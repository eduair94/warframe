import type { BaroItem, BaroNow } from '~/utils/baro-types'

/**
 * Where Baro is now, and the page asking the API again when that may have changed. The first value travels with the
 * page, so the browser starts from what the server painted.
 */
export function useBaroClock(source: () => Pick<BaroNow, 'visit' | 'expected'> | null | undefined, refresh: () => Promise<unknown>) {
  const now = useState<number>('baro-now', () => Date.now())
  const moment = computed(() => baroMoment(source() ?? { visit: null, expected: [] }, now.value))
  let asked = 0
  let timer: ReturnType<typeof setInterval> | undefined

  function check() {
    const was = moment.value.here
    now.value = Date.now()
    // A tab nobody looks at does not ask; it catches up at the first check after it is opened.
    if (document.hidden) return
    if (now.value - asked < pollEvery(moment.value, now.value) && was === moment.value.here) return
    asked = now.value
    refresh()
  }
  onMounted(() => {
    check()
    timer = setInterval(check, 20_000)
    document.addEventListener('visibilitychange', check)
  })
  onBeforeUnmount(() => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', check)
  })
  return { now, moment }
}

/** How an item of Baro is written on the page: its name, picture, prices and dates in the language of the reader. */
export function useBaroText(now: Ref<number>) {
  const { t, locale } = useI18n()
  const { localName } = useLocalizedName()
  return {
    nameOf: (item: BaroItem) => localName('items', item.slug, item.name),
    pictureOf: (item: BaroItem) => (item.image ? WFCD_IMAGE_BASE + encodeURIComponent(item.image) : THUMB_PLACEHOLDER),
    ago: (date: string) => formatRelativeTime(Date.parse(date), now.value, locale.value),
    date: (value: string | number, style?: 'day' | 'date' | 'time') => baroDate(value, locale.value, style),
    days: (count: number) => daysText(count, locale.value),
    plat: (value: number | null | undefined) => (value === null || value === undefined ? '—' : t('baro.plat', { n: fmtPlat(value) })),
  }
}

/** Hides the spinner that covers every page until it is ready. */
export function useBaroReady() {
  onMounted(() => {
    const el = document.getElementById('spinner-wrapper')
    if (el) el.style.display = 'none'
  })
}
