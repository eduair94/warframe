import type { BaroVideo } from '~/utils/baro-types'

/**
 * What to spend the first ducats on, in order: the mods that go into the most builds. The reason of each one is
 * `baro.picks.<slug>`. The price, the dates and the advice next to it come from the API.
 */
export const BARO_PICKS = [
  'primed_continuity',
  'primed_flow',
  'primed_pressure_point',
  'primed_reach',
  'primed_target_cracker',
  'primed_ravage',
  'primed_cryo_rounds',
  'primed_bane_of_grineer',
] as const

/** Guides that do not get old between visits. The ids were checked against YouTube on 2026-12-30. */
export const BARO_GUIDES: BaroVideo[] = [
  { id: 'LHuTBVAcx0Y', title: "The Ultimate Guide to Farm Ducats Fast for Baro Ki'Teer in Warframe", channel: 'Hunkpain Gaming', language: 'en', publishedAt: '2026-07-09T16:00:22.000Z' },
  { id: 'WbH29n8kBTI', title: 'How To Farm All Primed Mods In Warframe!', channel: 'Pupsker', language: 'en', publishedAt: '2024-05-04T14:00:23.000Z' },
  { id: 'eHrEo6mhiVk', title: "Warframe Baro Ki'Teer Full Primed Mods List | Void Trader Recommendations", channel: 'Pupsker', language: 'en', publishedAt: '2024-05-17T12:30:33.000Z' },
  { id: 'dUzqDGgT4to', title: "BASURA PRIME DUCADOS OROKIN VENDER COMPRAR WARFRAME - BARO KI'TEER", channel: 'IR4_IR4 WARFRAME', language: 'es', publishedAt: '2023-04-15T13:55:19.000Z' },
  { id: 'f0cVhX63hEQ', title: 'WARFRAME | BARO TENNOCON 2026: Qué Comprar Primero y Qué NO Vale Tus Ducados', channel: 'MISTER GAMER', language: 'es', publishedAt: '2026-07-08T18:00:28.000Z' },
  { id: 'sd4AY03XKUg', title: 'TUDO SOBRE O BARO KI TEER DA TENNOCON (E COMO EU FIZ 25.000 PLATINAS COM 1.900 PLATINAS)', channel: 'VoidFissure', language: 'pt', publishedAt: '2025-07-24T02:35:34.000Z' },
]
