import { siteOrigin } from "../publicOrigin";
import { channelDocs, feedAddress } from "./channels";
import { recentEvents, type AlertEvent } from "./events";

const xml = (text: string): string =>
  // eslint-disable-next-line no-control-regex
  text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export function feedXml(secret: string, locale: string, events: AlertEvent[]): string {
  const items = events
    .map(
      (one) =>
        `<item><title>${xml(one.title)}</title><description>${xml(one.body)}</description><link>${xml(siteOrigin() + one.path)}</link><guid isPermaLink="false">${xml(one.id)}</guid><pubDate>${one.at.toUTCString()}</pubDate></item>`
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>Warframe Market Analytics</title><link>${xml(siteOrigin())}</link><description>Price alerts</description><language>${xml(locale)}</language><ttl>5</ttl><atom:link href="${xml(feedAddress(secret))}" rel="self" type="application/rss+xml"/>${items}</channel></rss>`;
}

/** The feed behind a secret address, or null. */
export async function readFeed(secret: string): Promise<string | null> {
  if (!/^[A-Za-z0-9]{32}$/.test(secret)) return null;
  const doc = await channelDocs().findOne({ "rss.secret": secret }, { projection: { uid: 1, locale: 1 } });
  return doc && feedXml(secret, doc.locale, await recentEvents(doc.uid));
}
