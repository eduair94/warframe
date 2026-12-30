/** The pages of the site as the menu (layouts/default.vue) and the footer (SiteFooter.vue) list them. */
export interface NavLink {
  to: string
  // i18n token resolved via t('nav.items.' + key)
  key: string
  icon: string
  exact?: boolean
  group?: string | null
}

export const navLinks: NavLink[] = [
  { to: '/', key: 'home', icon: 'mdi-home-variant', exact: true, group: null },
  { to: '/set', key: 'setPrices', icon: 'mdi-cube-outline', group: 'Prices' },
  { to: '/relic', key: 'relicPrices', icon: 'mdi-diamond-stone', group: 'Prices' },
  { to: '/live', key: 'liveSignals', icon: 'mdi-access-point', group: 'Analytics' },
  { to: '/comparison', key: 'setVsParts', icon: 'mdi-scale-balance', group: 'Analytics' },
  { to: '/relics-value', key: 'relicValue', icon: 'mdi-treasure-chest-outline', group: 'Analytics' },
  { to: '/flip', key: 'flipFinder', icon: 'mdi-trending-up', group: 'Analytics' },
  { to: '/screener', key: 'screener', icon: 'mdi-table-search', group: 'Analytics' },
  { to: '/movers', key: 'topMovers', icon: 'mdi-swap-vertical-bold', group: 'Analytics' },
  { to: '/volatility', key: 'volatility', icon: 'mdi-pulse', group: 'Analytics' },
  { to: '/timing', key: 'timing', icon: 'mdi-clock-alert-outline', group: 'Analytics' },
  { to: '/vault-spikes', key: 'vaultSpikes', icon: 'mdi-rocket-launch-outline', group: 'Analytics' },
  { to: '/vaulted', key: 'vaulted', icon: 'mdi-lock-outline', group: 'Analytics' },
  { to: '/vaulted-worth', key: 'vaultedWorth', icon: 'mdi-cart-check', group: 'Analytics' },
  { to: '/star-chart', key: 'starChart', icon: 'mdi-orbit', group: 'Analytics' },
  { to: '/star-chart-3d', key: 'dropMap3d', icon: 'mdi-rotate-orbit', group: 'Analytics' },
  { to: '/mission', key: 'missions', icon: 'mdi-map-search-outline', group: 'Analytics' },
  { to: '/ducats', key: 'ducats', icon: 'mdi-cash-multiple', group: 'Analytics' },
  { to: '/baro', key: 'baro', icon: 'mdi-storefront-outline', group: 'Tools' },
  { to: '/endo', key: 'endoPlat', icon: 'mdi-swap-horizontal', group: 'Tools' },
  { to: '/relic-farming', key: 'relicFarming', icon: 'mdi-timer-sand', group: 'Tools' },
  { to: '/forma-relics', key: 'formaRelics', icon: 'mdi-vector-triangle', group: 'Tools' },
  { to: '/riven-value', key: 'rivenValue', icon: 'mdi-star-four-points-outline', group: 'Tools' },
  { to: '/assistant', key: 'assistant', icon: 'mdi-creation', group: 'Tools' },
  { to: '/portfolio', key: 'portfolio', icon: 'mdi-briefcase-variant-outline', group: 'Tools' },
  { to: '/tools', key: 'communityTools', icon: 'mdi-tools', group: 'Tools' },
  { to: '/foundry', key: 'foundry', icon: 'mdi-anvil', group: 'Account' },
  { to: '/vault', key: 'vault', icon: 'mdi-treasure-chest', group: 'Account' },
  { to: '/goals', key: 'goals', icon: 'mdi-target', group: 'Account' },
  { to: '/ledger', key: 'ledger', icon: 'mdi-notebook-outline', group: 'Account' },
  { to: '/account', key: 'account', icon: 'mdi-account-cog-outline', group: 'Account' },
  { to: '/guides', key: 'knowledgeCenter', icon: 'mdi-book-open-page-variant', group: 'Guides' },
  { to: '/guides/new-player', key: 'newPlayerGuide', icon: 'mdi-flag-checkered', group: 'Guides' },
  { to: '/faq', key: 'faq', icon: 'mdi-help-circle-outline', group: 'Guides' },
  { to: '/guides/endo', key: 'endoGuide', icon: 'mdi-book-open-variant', group: 'Guides' },
  { to: '/circuit', key: 'circuit', icon: 'mdi-calendar-sync', group: 'Resources' },
  { to: '/creators', key: 'creators', icon: 'mdi-youtube', group: 'Resources' },
  { to: '/developers', key: 'developers', icon: 'mdi-api', group: 'Resources' },
]

/** Where to go next, at the end of every page: the pages people open most, four or five per group. */
const FOOTER_PAGES: Record<string, string[]> = {
  prices: ['/set', '/relic', '/relics-value', '/vaulted-worth'],
  analytics: ['/live', '/flip', '/movers', '/comparison'],
  tools: ['/baro', '/foundry', '/circuit', '/riven-value', '/tools'],
  guides: ['/guides', '/guides/new-player', '/guides/endo', '/faq'],
}
export const footerGroups = Object.entries(FOOTER_PAGES).map(([key, pages]) => ({
  key,
  links: pages.map((to) => navLinks.find((link) => link.to === to)!),
}))
