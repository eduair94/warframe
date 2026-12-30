import { siteOrigin } from "../publicOrigin";
import { findRows, marketRows } from "../publicApi/market";
import { readParams } from "../publicApi/params";
import { REGISTRY, type ReadContext } from "../publicApi/registry";
import { botWords, type BotWords } from "./words";

/**
 * The commands that read the market. They show what the reads of the public API answer (services/publicApi/registry.ts):
 * nothing is computed here.
 */
type Row = Record<string, any>;
const GOLD = 0xc9a84c;

const plat = (value: number | null | undefined): string =>
  value === null || value === undefined ? "—" : `**${value.toLocaleString("en-US", { maximumFractionDigits: 1 })}** p`;
const signed = (value: number | null | undefined): string => (value === null || value === undefined ? "—" : `${value > 0 ? "+" : ""}${value}%`);
const field = (name: string, value: string, inline = true) => ({ name, value: value.slice(0, 1024) || "—", inline });

/** Whole lines up to the size that Discord takes. */
function lines(list: string[], max = 1024): string {
  let text = "";
  for (const line of list) {
    if (text.length + line.length + 1 > max) break;
    text += `${line}\n`;
  }
  return text.trim();
}

interface Card {
  title: string;
  /** The path of its page. */
  page?: string;
  description?: string;
  fields?: ReturnType<typeof field>[];
}
type Show = (data: Row, words: BotWords, link: (row: Row) => string) => Card;

interface MarketCommand {
  description: string;
  /** Spanish and Portuguese; Discord shows English to the others. */
  es: string;
  pt: string;
  read: string;
  /** What is typed, and which names complete it. */
  option?: { name: string; description: string; es: string; pt: string; among: "items" | "sets" | "relics" | "rivens" };
  show: Show;
}

export const MARKET_COMMANDS: Record<string, MarketCommand> = {
  price: {
    description: "Price, volume and trend of any item",
    es: "Precio, ventas y tendencia de cualquier objeto",
    pt: "Preço, vendas e tendência de qualquer item",
    read: "get_item",
    option: { name: "item", description: "Name of the item", es: "Nombre del objeto", pt: "Nome do item", among: "items" },
    show: (row, w) => ({
      title: row.name,
      page: row.page,
      description: row.volume48h < 5 ? w.thin : undefined,
      fields: [
        field(w.price, plat(row.price)),
        field(w.bid, plat(row.buyOffer)),
        field(w.average, plat(row.average48h)),
        field(w.volume, String(row.volume48h)),
        field(w.change, [row.changePct.day, row.changePct.week, row.changePct.month].map(signed).join(" · ")),
        field(w.range, `${plat(row.history.lowestAverage)} – ${plat(row.history.highestAverage)}`),
      ],
    }),
  },
  relic: {
    description: "Open a relic or sell it: what it is worth",
    es: "Abrir una reliquia o venderla: cuánto vale",
    pt: "Abrir uma relíquia ou vender: quanto vale",
    read: "get_relic",
    option: { name: "relic", description: "Name of the relic", es: "Nombre de la reliquia", pt: "Nome da relíquia", among: "relics" },
    show: (row, w, link) => ({
      title: row.name,
      page: row.page,
      description: w[row.source as "vaulted"],
      fields: [
        field(w.intact, plat(row.expectedValue.intact)),
        field(w.radiant, plat(row.expectedValue.radiant)),
        field(w.relicPrice, plat(row.relicPrice)),
        field(
          w.drops,
          lines(row.drops.map((one: Row) => `${link(one)} · ${plat(one.price)} · ${one.chancePct.intact}% → ${one.chancePct.radiant}%`)),
          false
        ),
      ],
    }),
  },
  set: {
    description: "A Prime set: whole or part by part",
    es: "Un set Prime: entero o por partes",
    pt: "Um conjunto Prime: inteiro ou por partes",
    read: "get_set",
    option: { name: "set", description: "Name of the set", es: "Nombre del set", pt: "Nome do conjunto", among: "sets" },
    show: (row, w, link) => ({
      title: row.name,
      page: row.page,
      fields: [
        field(w.wholeSet, plat(row.price)),
        field(w.byParts, plat(row.partsPrice)),
        field(w.volume, String(row.volume48h)),
        field(
          w.parts,
          lines(row.parts.map((one: Row) => `${one.quantity > 1 ? `${one.quantity}× ` : ""}${link(one)} · ${plat(one.price)}`)),
          false
        ),
      ],
    }),
  },
  riven: {
    description: "What rivens of a weapon cost",
    es: "Cuánto cuestan los rivens de un arma",
    pt: "Quanto custam os rivens de uma arma",
    read: "get_riven_stats",
    option: { name: "weapon", description: "Name of the weapon", es: "Nombre del arma", pt: "Nome da arma", among: "rivens" },
    show: (row, w) => ({
      title: row.name,
      page: row.page,
      description: w.asksNote,
      fields: [
        field(w.asks, `${plat(row.askPrice.quarter)} – ${plat(row.askPrice.median)} – ${plat(row.askPrice.threeQuarters)}`),
        field(w.listed, String(row.listed)),
        field(w.disposition, String(row.disposition ?? "—")),
        field(w.stats, lines(row.medianAskByPositiveStat.slice(0, 8).map((one: Row) => `${one.stat} · ${plat(one.medianAsk)}`)), false),
      ],
    }),
  },
  drops: {
    description: "Where an item drops, with the chance",
    es: "Dónde sale un objeto, con la probabilidad",
    pt: "Onde um item cai, com a chance",
    read: "get_item_drops",
    option: { name: "item", description: "Name of the item", es: "Nombre del objeto", pt: "Nome do item", among: "items" },
    show: (row, w, link) => ({
      title: row.name,
      page: row.page,
      description: row.missions.length || row.relics.length ? undefined : w.nothingDrops,
      fields: [
        ...(row.missions.length
          ? [
              field(
                w.missions,
                lines(
                  row.missions
                    .slice(0, 8)
                    .map((one: Row) => `${link(one)} · ${one.mission}${one.rotation ? ` ${one.rotation}` : ""} · ${one.chancePct}%`)
                ),
                false
              ),
            ]
          : []),
        ...(row.relics.length
          ? [field(w.relics, lines(row.relics.slice(0, 10).map((one: Row) => `${link(one)} · ${one.chancePct}%`)), false)]
          : []),
      ],
    }),
  },
  today: {
    description: "What moves in the market today",
    es: "Qué se mueve en el mercado hoy",
    pt: "O que se move no mercado hoje",
    read: "get_highlights",
    show: (data, w, link) => ({
      title: w.today,
      page: "/",
      fields: [
        field(w.rising, lines(data.rising.map((one: Row) => `${link(one)} · ${plat(one.price)} · ${signed(one.weekPct)}`)), false),
        field(w.falling, lines(data.falling.map((one: Row) => `${link(one)} · ${plat(one.price)} · ${signed(one.weekPct)}`)), false),
        field(w.toOpen, lines(data.relicsToOpen.map((one: Row) => `${link(one)} · ${plat(one.expectedValue)}`)), false),
        field(
          w.setsFromParts,
          lines(data.setsFromParts.map((one: Row) => `${link(one)} · ${plat(one.setPrice)} · ${w.saves} ${plat(one.savedByParts)}`)),
          false
        ),
      ],
    }),
  },
};

const ACCOUNT_COMMANDS = {
  link: ["Connect your Tenno Ledger account and get your roles", "Conecta tu cuenta de Tenno Ledger y recibe tus roles", "Conecte sua conta do Tenno Ledger e receba seus cargos"],
  unlink: ["Disconnect your Tenno Ledger account", "Desconecta tu cuenta de Tenno Ledger", "Desconecte sua conta do Tenno Ledger"],
  help: ["What this bot does", "Qué hace este bot", "O que este bot faz"],
} as const;

const localized = (es: string, pt: string) => ({ "es-ES": es, "es-419": es, "pt-BR": pt });

/** What Discord has to know about the commands. They work in servers, in direct messages and for who adds the app to their account. */
export function commandList() {
  const everywhere = { type: 1, integration_types: [0, 1], contexts: [0, 1, 2] };
  return [
    ...Object.entries(MARKET_COMMANDS).map(([name, { description, es, pt, option }]) => ({
      ...everywhere,
      name,
      description,
      description_localizations: localized(es, pt),
      options: option
        ? [
            {
              type: 3,
              name: option.name,
              description: option.description,
              description_localizations: localized(option.es, option.pt),
              required: true,
              autocomplete: true,
              max_length: 100,
            },
          ]
        : [],
    })),
    ...Object.entries(ACCOUNT_COMMANDS).map(([name, [description, es, pt]]) => ({
      ...everywhere,
      name,
      description,
      description_localizations: localized(es, pt),
    })),
  ];
}

/** A page of the site in the language of the person. */
export function pageUrl(path: string, language: string): string {
  return `${siteOrigin()}${language === "en" ? "" : `/${language}`}${path === "/" && language !== "en" ? "" : path}`;
}

export const linkButton = (label: string, url: string) => [{ type: 1, components: [{ type: 2, style: 5, label, url }] }];

/** The message with the answer of a command. */
export async function marketMessage(name: string, typed: string, language: string, ctx: ReadContext) {
  const command = MARKET_COMMANDS[name];
  const read = REGISTRY.find((one) => one.name === command.read)!;
  const data = (await read.run(ctx, readParams(read.params, command.option ? { slug: typed } : {}))) as Row;
  const words = botWords(language);
  const link = (row: Row) => (row.page ? `[${row.name}](${pageUrl(row.page, language)})` : String(row.name));
  const { page, ...card } = command.show(data, words, link);
  const url = pageUrl(page ?? "/", language);
  return { embeds: [{ ...card, url, color: GOLD, footer: { text: "Tenno Ledger" } }], components: linkButton(words.open, url) };
}

const CHOICES = 25;

/** What completes the word that is being typed, also with the names of the game in the language of the person. */
export async function completions(name: string, typed: string, language: string, { reads }: ReadContext) {
  const among = MARKET_COMMANDS[name]?.option?.among;
  if (!among) return [];
  const names: Record<string, string> | undefined =
    language === "en" || among === "rivens"
      ? undefined
      : await reads
          .get(`/i18n/items/${language}`)
          .then((data) => data.map)
          .catch(() => undefined);
  let rows: { item_name: string; url_name: string; volume?: number }[];
  if (among === "rivens") rows = (await reads.get("/riven_weapons")).weapons;
  else {
    rows = (await marketRows(reads)).rows;
    if (among === "sets") rows = rows.filter((row) => /_set$/.test(row.url_name));
    if (among === "relics") rows = rows.filter((row) => /_relic$/.test(row.url_name));
  }
  const found = typed.trim() ? findRows(rows, typed, names) : [...rows].sort((a, b) => (b.volume || 0) - (a.volume || 0));
  return found
    .filter((row) => row.url_name.length <= 100)
    .slice(0, CHOICES)
    .map((row) => ({ name: (names?.[row.url_name] ?? row.item_name).slice(0, 100), value: row.url_name }));
}
