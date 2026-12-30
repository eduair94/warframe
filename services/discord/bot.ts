import type { KeyObject } from "crypto";
import { DISCORD, DISCORD_LINK_HASH } from "../../app/app/utils/discord";
import { returnDaily, takeDaily } from "../dailyCounter";
import { reportError } from "../ErrorReporting";
import { apiOrigin } from "../publicOrigin";
import { FixedWindow, MINUTE } from "../publicApi/limits";
import { ApiError } from "../publicApi/params";
import type { ReadContext } from "../publicApi/registry";
import { discordCall, discordConfigured, DiscordError, fromDiscord, discordToken, publicKeyOf, type DiscordPerson } from "./api";
import { commandList, completions, linkButton, MARKET_COMMANDS, marketMessage, pageUrl } from "./commands";
import { DiscordRoles } from "./links";
import { botWords, siteLanguage } from "./words";

const PING = 1;
const COMMAND = 2;
const COMPLETE = 4;
const ONLY_YOU = 64;
/** Discord waits three seconds for an answer; after this one it is told that the answer comes later. */
const QUICK_MS = 1_800;
const COMMANDS_PER_MINUTE = 20;
/** Every key typed asks for names. */
const TYPED_PER_MINUTE = 200;
const ROLES_EVERY_MS = 10 * MINUTE;
const START_AGAIN_MS = 2 * MINUTE;
/** The hour, in UTC, of the daily message. */
const HIGHLIGHTS_HOUR = 15;
const HIGHLIGHTS = "discord-highlights";

type Message = Record<string, unknown>;

/**
 * The Discord bot: slash commands that arrive as signed requests, the roles of the server and a daily message. No open
 * connection to Discord and no process of its own.
 */
export class DiscordBot {
  private key: KeyObject | null = null;
  private applicationId = "";
  private keepingUp = false;
  private readonly commands = new FixedWindow(COMMANDS_PER_MINUTE, MINUTE);
  private readonly typed = new FixedWindow(TYPED_PER_MINUTE, MINUTE);

  constructor(
    private readonly context: Pick<ReadContext, "reads" | "pages">,
    readonly roles = new DiscordRoles()
  ) {}

  enabled(): boolean {
    return !!this.key;
  }

  /** Learns who the bot is, then tells Discord its commands and where to send them. Tried again until it works. */
  async start(): Promise<void> {
    if (!discordConfigured()) return;
    try {
      const app = await discordCall("GET", "/applications/@me");
      this.applicationId = app.id;
      this.key = publicKeyOf(app.verify_key);
      // Before the rest, which may fail: a paid role has to end also while the commands do not work.
      this.keepUp();
      await discordCall("PUT", `/applications/${app.id}/commands`, commandList());
      // Discord calls the address at once and refuses it if the answer is wrong, so the key has to be here already.
      const address = `${apiOrigin()}/discord/interactions`;
      if (app.interactions_endpoint_url !== address)
        await discordCall("PATCH", "/applications/@me", { interactions_endpoint_url: address });
    } catch (error) {
      console.error("[discord] the bot did not start:", (error as Error).message);
      setTimeout(() => void this.start(), START_AGAIN_MS).unref();
    }
  }

  private keepUp(): void {
    if (this.keepingUp) return;
    this.keepingUp = true;
    const pass = () =>
      void Promise.allSettled([this.roles.syncAll(), this.highlights()]).then((results) => {
        for (const one of results) if (one.status === "rejected") console.error("[discord]", one.reason?.message);
      });
    setTimeout(pass, MINUTE).unref();
    setInterval(pass, ROLES_EVERY_MS).unref();
  }

  /** The answer to a request of Discord. Throws the 401 that Discord checks for when the signature is wrong. */
  async receive(headers: Record<string, unknown>, rawBody: string): Promise<Message> {
    if (!this.key || !fromDiscord(this.key, headers, rawBody)) throw new ApiError(401, "bad_signature", "Not from Discord.");
    const sent = JSON.parse(rawBody);
    if (sent.type === PING) return { type: 1 };
    const user = sent.member?.user ?? sent.user;
    const person: DiscordPerson = { id: String(user?.id ?? ""), name: String(user?.username ?? "Discord") };
    const name = String(sent.data?.name ?? "");
    const typed = String(sent.data?.options?.[0]?.value ?? "").slice(0, 100);
    const language = siteLanguage(sent.locale);

    if (sent.type === COMPLETE) {
      const choices =
        this.typed.take(person.id, Date.now()) < 0
          ? []
          : await within(QUICK_MS, completions(name, typed, language, this.context as ReadContext)).catch(() => null);
      return { type: 8, data: { choices: choices ?? [] } };
    }
    if (sent.type !== COMMAND) throw new ApiError(400, "bad_request", "Unknown interaction.");

    const words = botWords(language);
    if (this.commands.take(person.id, Date.now()) < 0) return reply({ content: words.slowDown, flags: ONLY_YOU });
    const work = this.run(name, typed, language, person).catch((error): Message => {
      if (error instanceof ApiError && error.status < 500) return { content: error.message.slice(0, 1900), flags: ONLY_YOU };
      if (!(error instanceof ApiError)) reportError(error, "discord");
      return { content: words.failed, flags: ONLY_YOU };
    });
    const quick = await within(QUICK_MS, work);
    if (quick) return reply(quick);
    void work
      .then(async (message) => {
        // The message to change exists only once Discord has read the answer of below.
        await new Promise((resolve) => setTimeout(resolve, 1_000));
        const { flags: _flags, ...rest } = message;
        return discordCall("PATCH", `/webhooks/${this.applicationId}/${sent.token}/messages/@original`, safe(rest));
      })
      .catch((error) => console.error("[discord] late answer:", (error as Error).message));
    return { type: 5, data: MARKET_COMMANDS[name] ? {} : { flags: ONLY_YOU } };
  }

  private async run(name: string, typed: string, language: string, person: DiscordPerson): Promise<Message> {
    if (Object.hasOwn(MARKET_COMMANDS, name)) return marketMessage(name, typed, language, this.context as ReadContext);
    const words = botWords(language);
    if (name === "link") {
      const uid = await this.roles.accountOf(person.id);
      const state = uid ? await this.roles.refresh(uid) : null;
      if (state) {
        const outside = !state.inServer && DISCORD.invite;
        return { content: outside ? `${words.linkedOutside} ${DISCORD.invite}` : words.linked, flags: ONLY_YOU };
      }
      return {
        embeds: [{ title: words.linkTitle, description: words.linkText, color: 0xc9a84c }],
        components: linkButton(words.linkButton, `${pageUrl("/account", language)}#${DISCORD_LINK_HASH}${discordToken(person)}`),
        flags: ONLY_YOU,
      };
    }
    if (name === "unlink") {
      const done = await this.roles.unlink({ discordId: person.id });
      return { content: done ? words.unlinked : words.notLinked, flags: ONLY_YOU };
    }
    return { content: words.help, flags: ONLY_YOU };
  }

  /** Once a day, what moves in the market. The count in the database keeps a restart from saying it twice. */
  private async highlights(now = new Date()): Promise<void> {
    const channel = DISCORD.channels.highlights;
    if (!channel || now.getUTCHours() < HIGHLIGHTS_HOUR) return;
    const message = await marketMessage("today", "", "en", this.context as ReadContext);
    if (!(await takeDaily(HIGHLIGHTS, 1, now))) return;
    try {
      await discordCall("POST", `/channels/${channel}/messages`, safe(message));
    } catch (error) {
      // Only when Discord said no. Without an answer the message may be there, and twice is worse than once less.
      if (error instanceof DiscordError) await returnDaily(HIGHLIGHTS, now);
      throw error;
    }
  }
}

/** Names of items and people never call anybody. */
const safe = (message: Message): Message => ({ ...message, allowed_mentions: { parse: [] } });
const reply = (message: Message): Message => ({ type: 4, data: safe(message) });

/** The result, or null when it takes longer. */
function within<T>(ms: number, work: Promise<T>): Promise<T | null> {
  let timer: NodeJS.Timeout;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
