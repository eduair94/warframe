// One word per concept and language, so a page does not call the same thing by another name than the next page.
// `vaulted` once had eight names in German. The words for relic and the refinements are those of the game.
export const GLOSSARY = {
  es: { relic: 'reliquia', vaulted: 'vedado/a', refinements: 'Intacta, Excepcional, Impecable, Radiante', ask: 'precio de venta', bid: 'oferta de compra' },
  pt: { relic: 'relíquia', vaulted: 'vedado/a', refinements: 'Intacta, Excepcional, Impecável, Radiante', ask: 'preço de venda', bid: 'oferta de compra' },
  de: { relic: 'Relikt', vaulted: 'im Tresor', refinements: 'Intakt, Außergewöhnlich, Makellos, Strahlend', ask: 'Verkaufspreis', bid: 'Kaufgebot' },
  fr: { relic: 'relique', vaulted: 'au coffre', refinements: 'Intacte, Exceptionnelle, Impeccable, Radieuse', ask: 'prix de vente', bid: "offre d'achat" },
  ru: { relic: 'реликвия', vaulted: 'в хранилище', refinements: 'Целая, Исключительная, Безупречная, Сияющая', ask: 'цена продажи', bid: 'цена покупки', names: { Riven: 'мод Разлома', Forma: 'Форма', 'Steel Path': 'Стальной путь' } },
  ko: { relic: '성유물', vaulted: '볼트', refinements: '온전한, 특별한, 완벽한, 빛나는', ask: '판매가', bid: '구매가', names: { Riven: '리벤', Forma: '포르마', Endo: '엔도', 'Steel Path': '스틸 패스', Warframe: '워프레임' } },
  ja: { relic: 'レリック', vaulted: 'ヴォルト入り', refinements: '無傷, 特別, 無欠, 光輝', ask: '売値', bid: '買値' },
  'zh-hans': { relic: '遗物', vaulted: '绝版', refinements: '完整, 优良, 无瑕, 光辉', ask: '卖价', bid: '买价', names: { Riven: '紫卡', Endo: '内融核心', 'Steel Path': '钢铁之路', 'Void Trace': '虚空光体', Circuit: '回廊', 'Prime Resurgence': 'Prime 重生' } },
  'zh-hant': { relic: '遺物', vaulted: '絕版', refinements: '完整, 優良, 無瑕, 光輝', ask: '賣價', bid: '買價', names: { Riven: '紫卡', Endo: '內融核心', 'Steel Path': '鋼鐵之路', 'Void Trace': '虛空光體', Circuit: '迴廊', 'Prime Resurgence': 'Prime 重生' } },
  pl: { relic: 'relikt', vaulted: 'w skarbcu', refinements: 'Nienaruszony, Wyjątkowy, Nieskazitelny, Promienny', ask: 'cena sprzedaży', bid: 'oferta kupna' },
  it: { relic: 'reliquia', vaulted: 'in caveau', refinements: 'Intatta, Eccezionale, Impeccabile, Radiosa', ask: 'prezzo di vendita', bid: "offerta d'acquisto" },
  uk: { relic: 'реліквія', vaulted: 'у сховищі', refinements: 'Ціла, Виняткова, Бездоганна, Сяйна', ask: 'ціна продажу', bid: 'ціна купівлі' },
}

export const ENGLISH_NAMES = ['Warframe', 'Prime', 'Riven', 'Endo', 'Forma', 'Kuva', 'Steel Path', 'Circuit', 'Incarnon Genesis', 'Prime Resurgence', 'Void Trace']

/** The rules of a prompt that keep the words of the site the same on every page. */
export function glossaryRules(locale) {
  const words = GLOSSARY[locale]
  const translated = Object.entries(words.names ?? {})
  return [
    `GLOSSARY, use these words and no other for the concept (inflect them as the sentence needs): relic = "${words.relic}"; vaulted (a relic or item that no longer drops) = "${words.vaulted}"; the refinements Intact, Exceptional, Flawless, Radiant = ${words.refinements}; ask (the price a seller asks; "low ask" = the cheapest seller) = "${words.ask}"; bid (the price a buyer offers) = "${words.bid}".`,
    ...(translated.length ? [`These names have a word the players of this language use: ${translated.map(([name, word]) => `${name} = "${word}"`).join('; ')}.`] : []),
    'Currencies and common resources (platinum, credits, ducats, resources) take the word players of this language say and type.',
    `Stay in English: ${ENGLISH_NAMES.filter((name) => !words.names?.[name]).join(', ')}, and the names of weapons, missions, sites and tools.`,
  ]
}
