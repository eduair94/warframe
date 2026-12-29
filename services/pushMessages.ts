/**
 * Localized copy for the Web Push notifications (Spec B). Pure — no I/O — so it
 * is safe to import from the unit-tested evaluator.
 *
 * One entry per locale of the site. An unknown locale falls back to its base
 * language and then to English.
 */
export type PushKind = 'below' | 'above' | 'atl'

export interface PushCopy {
  title: string
  body: string
}

export interface PushContext {
  item: string
  /** current sell price (below/above) */
  price?: number
  /** the user's threshold (below/above) */
  target?: number
  /** the all-time-low price, if known (atl) */
  atl?: number | null
}

type Builder = (c: PushContext) => PushCopy

const DICT: Record<string, Record<PushKind, Builder>> = {
  en: {
    below: (c) => ({ title: `${c.item} — price drop`, body: `Now ${c.price}p, at or below your ${c.target}p alert.` }),
    above: (c) => ({ title: `${c.item} — price rise`, body: `Now ${c.price}p, at or above your ${c.target}p alert.` }),
    atl: (c) => ({
      title: `${c.item} — all-time low`,
      body: c.atl != null ? `Cheapest in our records (~${c.atl}p) — a good time to buy.` : `Cheapest in our records — a good time to buy.`,
    }),
  },
  es: {
    below: (c) => ({ title: `${c.item} — baja de precio`, body: `Ahora ${c.price}p, en o por debajo de tu alerta de ${c.target}p.` }),
    above: (c) => ({ title: `${c.item} — subida de precio`, body: `Ahora ${c.price}p, en o por encima de tu alerta de ${c.target}p.` }),
    atl: (c) => ({
      title: `${c.item} — mínimo histórico`,
      body: c.atl != null ? `Lo más barato en nuestro historial (~${c.atl}p) — buen momento para comprar.` : `Lo más barato en nuestro historial — buen momento para comprar.`,
    }),
  },
  pt: {
    below: (c) => ({ title: `${c.item} — queda de preço`, body: `Agora ${c.price}p, igual ou abaixo do seu alerta de ${c.target}p.` }),
    above: (c) => ({ title: `${c.item} — alta de preço`, body: `Agora ${c.price}p, igual ou acima do seu alerta de ${c.target}p.` }),
    atl: (c) => ({
      title: `${c.item} — mínima histórica`,
      body: c.atl != null ? `O mais barato no nosso histórico (~${c.atl}p) — boa hora para comprar.` : `O mais barato no nosso histórico — boa hora para comprar.`,
    }),
  },
  de: {
    below: (c) => ({ title: `${c.item} — Preis gefallen`, body: `Jetzt ${c.price}p, auf oder unter deinem Alarm von ${c.target}p.` }),
    above: (c) => ({ title: `${c.item} — Preis gestiegen`, body: `Jetzt ${c.price}p, auf oder über deinem Alarm von ${c.target}p.` }),
    atl: (c) => ({ title: `${c.item} — Allzeittief`, body: `Günstigster Preis in unseren Daten${c.atl != null ? ` (~${c.atl}p)` : ''}: ein guter Zeitpunkt zum Kaufen.` }),
  },
  fr: {
    below: (c) => ({ title: `${c.item} — baisse de prix`, body: `Maintenant ${c.price}p, égal ou inférieur à votre alerte de ${c.target}p.` }),
    above: (c) => ({ title: `${c.item} — hausse de prix`, body: `Maintenant ${c.price}p, égal ou supérieur à votre alerte de ${c.target}p.` }),
    atl: (c) => ({ title: `${c.item} — plus bas historique`, body: `Le moins cher de notre historique${c.atl != null ? ` (~${c.atl}p)` : ''} : un bon moment pour acheter.` }),
  },
  ru: {
    below: (c) => ({ title: `${c.item} — цена упала`, body: `Сейчас ${c.price}p: не выше вашего порога ${c.target}p.` }),
    above: (c) => ({ title: `${c.item} — цена выросла`, body: `Сейчас ${c.price}p: не ниже вашего порога ${c.target}p.` }),
    atl: (c) => ({ title: `${c.item} — исторический минимум`, body: `Самая низкая цена за всё время наших наблюдений${c.atl != null ? ` (~${c.atl}p)` : ''}: хороший момент для покупки.` }),
  },
  ko: {
    below: (c) => ({ title: `${c.item} — 가격 하락`, body: `현재 ${c.price}p, 설정한 알림 ${c.target}p 이하입니다.` }),
    above: (c) => ({ title: `${c.item} — 가격 상승`, body: `현재 ${c.price}p, 설정한 알림 ${c.target}p 이상입니다.` }),
    atl: (c) => ({ title: `${c.item} — 역대 최저가`, body: `저희 기록상 가장 저렴합니다${c.atl != null ? ` (~${c.atl}p)` : ''}. 구매하기 좋은 때입니다.` }),
  },
  ja: {
    below: (c) => ({ title: `${c.item} — 値下がり`, body: `現在 ${c.price}p。設定した ${c.target}p 以下になりました。` }),
    above: (c) => ({ title: `${c.item} — 値上がり`, body: `現在 ${c.price}p。設定した ${c.target}p 以上になりました。` }),
    atl: (c) => ({ title: `${c.item} — 過去最安値`, body: `当サイトの記録で最安値です${c.atl != null ? `（約 ${c.atl}p）` : ''}。買い時です。` }),
  },
  'zh-hans': {
    below: (c) => ({ title: `${c.item} — 价格下跌`, body: `现价 ${c.price}p，已达到或低于你设置的 ${c.target}p。` }),
    above: (c) => ({ title: `${c.item} — 价格上涨`, body: `现价 ${c.price}p，已达到或高于你设置的 ${c.target}p。` }),
    atl: (c) => ({ title: `${c.item} — 历史最低价`, body: `我们记录中的最低价${c.atl != null ? `（约 ${c.atl}p）` : ''}，是买入的好时机。` }),
  },
  'zh-hant': {
    below: (c) => ({ title: `${c.item} — 價格下跌`, body: `現價 ${c.price}p，已達到或低於你設定的 ${c.target}p。` }),
    above: (c) => ({ title: `${c.item} — 價格上漲`, body: `現價 ${c.price}p，已達到或高於你設定的 ${c.target}p。` }),
    atl: (c) => ({ title: `${c.item} — 歷史最低價`, body: `我們記錄中的最低價${c.atl != null ? `（約 ${c.atl}p）` : ''}，是買入的好時機。` }),
  },
  pl: {
    below: (c) => ({ title: `${c.item} — spadek ceny`, body: `Teraz ${c.price}p: tyle co Twój próg ${c.target}p lub mniej.` }),
    above: (c) => ({ title: `${c.item} — wzrost ceny`, body: `Teraz ${c.price}p: tyle co Twój próg ${c.target}p lub więcej.` }),
    atl: (c) => ({ title: `${c.item} — najniższa cena w historii`, body: `Najtaniej w naszych danych${c.atl != null ? ` (~${c.atl}p)` : ''}: dobry moment na zakup.` }),
  },
  it: {
    below: (c) => ({ title: `${c.item} — prezzo in calo`, body: `Ora ${c.price}p, pari o inferiore al tuo avviso di ${c.target}p.` }),
    above: (c) => ({ title: `${c.item} — prezzo in aumento`, body: `Ora ${c.price}p, pari o superiore al tuo avviso di ${c.target}p.` }),
    atl: (c) => ({ title: `${c.item} — minimo storico`, body: `Il prezzo più basso nei nostri dati${c.atl != null ? ` (~${c.atl}p)` : ''}: un buon momento per comprare.` }),
  },
  uk: {
    below: (c) => ({ title: `${c.item} — ціна впала`, body: `Зараз ${c.price}p: не вище вашого порога ${c.target}p.` }),
    above: (c) => ({ title: `${c.item} — ціна зросла`, body: `Зараз ${c.price}p: не нижче вашого порога ${c.target}p.` }),
    atl: (c) => ({ title: `${c.item} — історичний мінімум`, body: `Найнижча ціна за весь час наших спостережень${c.atl != null ? ` (~${c.atl}p)` : ''}: гарний момент для покупки.` }),
  },
}

/** The locale itself, then its base language ("pt-BR" -> "pt"), then English. */
function knownLocale(locale = 'en'): string {
  const exact = locale.toLowerCase()
  return [exact, exact.split('-')[0]].find((code) => Object.hasOwn(DICT, code)) ?? 'en'
}

export function buildPushMessage(kind: PushKind, ctx: PushContext, locale?: string): PushCopy {
  return DICT[knownLocale(locale)][kind](ctx)
}
