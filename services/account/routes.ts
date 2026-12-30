import type { Request, Response } from "express";
import type Express from "../../Express/Express";
import type { AuthedRequest } from "../../Express/Express.interface";
import { CHANNELS, linkTelegram, readChannels, removeChannel, setChannel, setWeekly, stopEmail, unlinkTelegram } from "../alerts/channels";
import type { AlertDispatcher } from "../alerts/dispatcher";
import { recentEvents } from "../alerts/events";
import { readFeed } from "../alerts/feed";
import { wordsFor } from "../alerts/messages";
import { readLinkToken, telegram } from "../alerts/telegram";
import { SUPPORTER } from "../../app/app/utils/apiLimits";
import { collection } from "../collection";
import { COLLECTIONS } from "../../constants";
import { readDiscordToken } from "../discord/api";
import type { DiscordBot } from "../discord/bot";
import { firebaseAuth } from "../firebaseToken";
import { escapeHtml } from "../mailer";
import { callerAddress } from "../publicApi/limits";
import { ApiError, badRequest, notFound } from "../publicApi/params";
import { siteOrigin } from "../publicOrigin";
import type { SiteFeedback } from "../siteFeedback";
import type { UserDataService } from "../UserDataService";
import { sanitizeLocale } from "../userValidate";
import type { StoredUser } from "./AccountStore";
import type { ApiKeys } from "./ApiKeys";
import { chatId, clearChats, deleteChat, getChat, getPicture, listChats, MAX_CHAT_BODY, putChat, putPicture } from "./Chats";

export interface AccountRouteDeps {
  users: UserDataService;
  keys: ApiKeys;
  alerts: AlertDispatcher;
  feedback: SiteFeedback;
  discord: DiscordBot;
  /** Whether the account has a paid period. */
  isSupporter(uid: string): Promise<boolean>;
}

const body = (req: Request): Record<string, unknown> =>
  req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};

/**
 * Whose conversations these are. `x-chat-owner` is the account that the page thinks is open: if the session changed in
 * between, the request must not land in the other account.
 */
function chatOwner(req: AuthedRequest): string {
  if (req.headers["x-chat-owner"] !== req.user.uid) throw new ApiError(409, "session_changed", "The session changed.");
  if (Number(req.headers["content-length"] ?? 0) > MAX_CHAT_BODY) throw new ApiError(413, "too_large", "The conversation is too long.");
  return req.user.uid;
}

/** The person behind an optional token. A bad one counts as nobody: these routes are open to visitors. */
async function maybeUser(req: Request): Promise<string | null> {
  const token = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? "")?.[1];
  if (!token || !firebaseAuth.isEnabled()) return null;
  return firebaseAuth.verify(token).then(
    (user) => user.uid,
    () => null
  );
}

export function mountAccountRoutes(server: Express, { users, keys, alerts, feedback, discord, isSupporter }: AccountRouteDeps): void {
  // API keys of the account: name, permissions, last use. Never the key itself.
  server.accountRoute("get", "me/keys", async (req) => ({ keys: await keys.list(req.user.uid) }));
  // Makes a key. The answer is the only time it is shown.
  server.accountRoute("post", "me/keys", async (req) => {
    // A key reads the account document: make sure it is there.
    await users.getOrCreate(req.user);
    const { account, supporter } = SUPPORTER.keys;
    return keys.create(req.user.uid, body(req), (await isSupporter(req.user.uid)) ? supporter : account);
  });
  server.accountRoute("delete", "me/keys/:id", async (req) => {
    await keys.remove(req.user.uid, req.params.id);
    return { ok: true };
  });

  // Where price alerts go: email, webhook, Discord, Telegram, RSS.
  server.accountRoute("get", "me/channels", (req) => readChannels(req.user.uid));
  server.accountRoute("put", "me/channels/:name", async (req) => ({
    ...(await setChannel(req.user, req.params.name, body(req))),
    ...(await readChannels(req.user.uid)),
  }));
  server.accountRoute("delete", "me/channels/:name", async (req) => {
    await removeChannel(req.user.uid, req.params.name);
    return readChannels(req.user.uid);
  });
  server.accountRoute("post", "me/channels/:name/test", async (req) => {
    if (!CHANNELS.some((one) => one === req.params.name)) throw badRequest("There is no such channel.");
    await alerts.test(req.user.uid, req.params.name);
    return { ok: true };
  });
  // The weekly summary of a supporter, on or off.
  server.accountRoute("put", "me/weekly", async (req) => {
    await setWeekly(req.user.uid, body(req).on === true);
    return readChannels(req.user.uid);
  });
  // One-tap link to connect the Telegram bot.
  server.accountRoute("post", "me/channels/telegram/link", async (req) => {
    if (!telegram.enabled()) throw new ApiError(503, "unavailable", "Telegram alerts are off right now.");
    return { url: telegram.linkUrl(req.user.uid) };
  });
  // The Discord account of the person, for the roles of our server. `/link` of the bot gives the token.
  const discordState = async (uid: string) => ({ available: discord.enabled(), ...(await discord.roles.read(uid)) });
  server.accountRoute("get", "me/discord", (req) => discordState(req.user.uid));
  // Whose token this is, to show before the person says yes: somebody else could have sent the link.
  server.accountRoute("post", "me/discord/check", async (req) => {
    const person = readDiscordToken(body(req).token);
    if (!person) throw new ApiError(400, "expired_link", "This link is no longer valid. Write /link to the bot again.");
    return { name: person.name };
  });
  server.accountRoute("put", "me/discord", async (req) => {
    await discord.roles.link(req.user.uid, body(req).token);
    return discordState(req.user.uid);
  });
  server.accountRoute("delete", "me/discord", async (req) => {
    await discord.roles.unlink({ uid: req.user.uid });
    return discordState(req.user.uid);
  });
  // Alerts that fired in the last 30 days, and what happened with each delivery.
  server.accountRoute("get", "me/alerts/events", async (req) => ({
    events: (await recentEvents(req.user.uid)).map(({ id, at, kind, slug, name, price, target, title, body: text, deliveries }) => ({
      id,
      at,
      kind,
      slug,
      name,
      price,
      target,
      title,
      body: text,
      deliveries: deliveries.map(({ channel, state, error }) => ({ channel, state, error })),
    })),
  }));

  // AI conversations that the person chose to keep in the account.
  server.accountRoute("get", "me/chats", async (req) => ({ success: true, data: await listChats(chatOwner(req)) }));
  server.accountRoute("delete", "me/chats", async (req) => {
    await clearChats(chatOwner(req));
    return { success: true };
  });
  server.accountRoute("get", "me/chats/:id", async (req) => ({
    success: true,
    data: await getChat(chatOwner(req), chatId(req.params.id)),
  }));
  server.accountRoute("put", "me/chats/:id", async (req) => ({
    success: true,
    data: await putChat(chatOwner(req), chatId(req.params.id), req.body),
  }));
  server.accountRoute("delete", "me/chats/:id", async (req) => {
    await deleteChat(chatOwner(req), chatId(req.params.id));
    return { success: true };
  });
  server.accountRoute("get", "me/chats/images/:id", async (req) => ({
    success: true,
    data: await getPicture(chatOwner(req), chatId(req.params.id)),
  }));
  server.accountRoute("put", "me/chats/images/:id", async (req) => {
    await putPicture(chatOwner(req), chatId(req.params.id), body(req).data);
    return { success: true };
  });

  // Suggestions and bug reports, open to visitors.
  server.openRoute("post", "feedback", async (req) =>
    feedback.receive(req.body, callerAddress(req), await maybeUser(req), req.headers["user-agent"])
  );

  // The private RSS feed of an account. The secret is in the address.
  server.openRoute("get", "alerts/feed/:secret.xml", async (req, res) => {
    const xml = await readFeed(req.params.secret);
    if (!xml) throw notFound("There is no such feed.");
    res.type("application/rss+xml").set("X-Robots-Tag", "noindex").send(xml);
  });
  // The unsubscribe link of a mail. Opening it only asks: mail scanners open every link.
  server.openRoute("get", "alerts/stop/:token", async (_req, res) => stopPage(res, false));
  server.openRoute("post", "alerts/stop/:token", async (req, res) => {
    await stopEmail(req.params.token);
    stopPage(res, true);
  });

  // Commands that people write to the Discord bot. Discord sends wrong signatures on purpose and wants a 401.
  server.openRoute("post", "discord/interactions", async (req) =>
    discord.receive(req.headers, (req as Request & { rawBody?: string }).rawBody ?? "")
  );

  // Messages that people send to the Telegram bot: /start <token> connects, /stop disconnects.
  server.openRoute("post", "telegram/webhook", async (req) => {
    if (!telegram.fromTelegram(req.headers["x-telegram-bot-api-secret-token"])) throw new ApiError(403, "forbidden", "Not from Telegram.");
    // An error here would make Telegram send the same message again for hours.
    await botMessage(body(req).message as any).catch((error) =>
      console.error("[telegram]", (error as { status?: number }).status ?? "failed")
    );
    return { ok: true };
  });
}

function stopPage(res: Response, done: boolean): void {
  const text = done ? "You will not get these mails any more." : "Stop the price alerts by email?";
  const action = done
    ? `<a href="${escapeHtml(siteOrigin())}/account">Your account</a>`
    : `<form method="post"><button>Stop these mails</button></form>`;
  res
    .type("html")
    .set({
      "X-Robots-Tag": "noindex",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
    })
    .send(
      `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Price alerts</title><style>body{margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:16px;padding:16px;background:#0b0d14;color:#e8dfc8;font:18px/1.5 Arial,sans-serif;text-align:center}button{font:inherit;padding:10px 20px;border:0;background:#c9a84c;color:#14110a;cursor:pointer}a{color:#c9a84c}</style><p>${text}</p>${action}</html>`
    );
}

async function botMessage(
  message:
    | { text?: string; chat?: { id?: number; type?: string }; from?: { username?: string; first_name?: string; language_code?: string } }
    | undefined
): Promise<void> {
  const chat = message?.chat;
  if (!chat?.id || chat.type !== "private" || typeof message?.text !== "string") return;
  const [command, token = ""] = message.text.trim().split(/\s+/);
  const spoken = sanitizeLocale((message.from?.language_code ?? "en").split("-")[0]);
  if (command === "/stop") {
    await unlinkTelegram(chat.id);
    await telegram.send(chat.id, wordsFor(spoken).stopped);
  } else if (command === "/start") {
    const uid = readLinkToken(token);
    if (!uid) return telegram.send(chat.id, `${wordsFor(spoken).expired}\n${siteOrigin()}/account`);
    const user = await collection<StoredUser>(COLLECTIONS.USERS).findOne({ uid }, { projection: { locale: 1 } });
    const locale = sanitizeLocale(user?.locale ?? spoken);
    await linkTelegram(
      uid,
      chat.id,
      (message.from?.username ? `@${message.from.username}` : (message.from?.first_name ?? "Telegram")).slice(0, 60),
      locale
    );
    await telegram.send(chat.id, wordsFor(locale).linked);
  }
}
