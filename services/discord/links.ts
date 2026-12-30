import { DISCORD } from "../../app/app/utils/discord";
import { COLLECTIONS } from "../../constants";
import { adFreePeriod, parseDate, type StoredPayment } from "../adFreeRules";
import { collection } from "../collection";
import { ApiError } from "../publicApi/params";
import { discordCall, DiscordError, readDiscordToken, within } from "./api";

/** An account of the site and the Discord account that belongs to it. One of each. */
export interface DiscordLink {
  uid: string;
  discordId: string;
  name: string;
  linkedAt: Date;
  /**
   * The roles that the person may have from us: written before giving one, dropped after taking it back, so that a call
   * without an answer never leaves a role that nobody remembers. Null: not in the server at the last try.
   */
  given: string[] | null;
  /** Whether the last try got to its end. */
  settled: boolean;
  triedAt: Date | null;
}
export const discordLinks = () => collection<DiscordLink>(COLLECTIONS.DISCORD_LINKS);

/** The highest payment that still has time left, so that a second, smaller one does not lower the role of the first. */
export function supporterAmount(payments: StoredPayment[], adsSince: Date | null, now: Date): number {
  const paid = payments
    .filter((one) => one.status === "approved" && one.approvedAt)
    .sort((a, b) => a.approvedAt!.getTime() - b.approvedAt!.getTime());
  return Math.max(0, ...paid.filter((_, index) => adFreePeriod(paid.slice(0, index + 1), adsSince, now).active).map((one) => one.amount));
}

/** The roles an account has a right to. */
export function rolesFor(amount: number, { roles } = DISCORD): string[] {
  const steps = Object.keys(roles.supporters)
    .map(Number)
    .filter((step) => step <= amount);
  return [roles.linked, steps.length ? roles.supporters[Math.max(...steps)] : ""].filter(Boolean);
}

const NOT_IN_SERVER = 10007;
/** In place of the account, from the moment a link ends until its roles are taken back. */
const removedMark = (discordId: string): string => `removed:${discordId}`;
const isRemoved = (link: DiscordLink): boolean => link.uid === removedMark(link.discordId);
/** Somebody who is not in the server is looked for again once a day, and at once with `/link`. */
const TRY_AGAIN_MS = 24 * 60 * 60_000;
const rolePath = (discordId: string, role: string) => `/guilds/${DISCORD.guild}/members/${discordId}/roles/${role}`;

async function paymentsOf(uids: string[]): Promise<Map<string, StoredPayment[]>> {
  const rows = await collection<any>(COLLECTIONS.AD_FREE_PAYMENTS)
    .find({ uid: { $in: uids }, status: "approved" })
    .toArray();
  const byUid = new Map<string, StoredPayment[]>();
  for (const { _id, ...rest } of rows) byUid.set(rest.uid, [...(byUid.get(rest.uid) ?? []), { id: _id, ...rest }]);
  return byUid;
}

const UNKNOWN_ROLE = 10011;

/** Gives and takes roles until the person has the wanted ones. Only our own roles are ever touched. */
async function applyRoles(link: DiscordLink, wanted: string[], now: Date): Promise<void> {
  const save = (change: Partial<DiscordLink>) => discordLinks().updateOne({ discordId: link.discordId }, { $set: { triedAt: now, ...change } });
  let given = [...new Set([...(link.given ?? []), ...wanted])];
  await save({ given, settled: false });
  try {
    // Taking back goes first: a role that cannot be given must not keep a paid one from ending.
    for (const role of given.filter((one) => !wanted.includes(one))) {
      await discordCall("DELETE", rolePath(link.discordId, role)).catch((error) => {
        if (!(error instanceof DiscordError) || error.code !== UNKNOWN_ROLE) throw error;
      });
      given = given.filter((one) => one !== role);
      await save({ given });
    }
    // Also the ones that it should have: who left the server and came back lost them. Giving one twice changes nothing.
    for (const role of wanted) await discordCall("PUT", rolePath(link.discordId, role));
    await save({ settled: true });
  } catch (error) {
    if (!(error instanceof DiscordError) || error.code !== NOT_IN_SERVER) throw error;
    // Who leaves the server loses its roles there.
    await save({ given: null, settled: true });
  }
}

const BATCH = 200;
const SOON_MS = 4_000;
const SLOW_DOWNS = 3;
const MAX_WAIT_MS = 60_000;

export class DiscordRoles {
  private running = false;
  private readonly turns = new Map<string, Promise<unknown>>();

  constructor(private readonly adsSince: string | undefined = process.env.ADS_LIVE_SINCE) {}

  /**
   * One change at a time for each Discord account, on the row as it is at that moment. The API is one process. Without
   * this, a role given by one could arrive after another took it back and deleted the row. Never one turn inside another.
   */
  private inTurn<T>(discordId: string, work: () => Promise<T>): Promise<T> {
    const turn = (this.turns.get(discordId) ?? Promise.resolve()).then(work, work);
    const done = turn
      .catch(() => undefined)
      .then(() => {
        if (this.turns.get(discordId) === done) this.turns.delete(discordId);
      });
    this.turns.set(discordId, done);
    return turn;
  }

  /** Looks at every link and calls Discord only for the ones that changed. */
  async syncAll(now = new Date()): Promise<void> {
    if (this.running || !DISCORD.guild) return;
    this.running = true;
    try {
      let batch: DiscordLink[] = [];
      for await (const link of discordLinks().find({}).batchSize(BATCH)) {
        batch.push(link as DiscordLink);
        if (batch.length === BATCH) {
          await this.sync(batch, now);
          batch = [];
        }
      }
      if (batch.length) await this.sync(batch, now);
    } finally {
      this.running = false;
    }
  }

  private async sync(links: DiscordLink[], now: Date): Promise<void> {
    const payments = await paymentsOf(links.map((link) => link.uid));
    for (const link of links) {
      if (this.isRight(link, payments.get(link.uid) ?? [], now)) continue;
      try {
        await this.patiently(() => this.settle(link.discordId, now));
      } catch (error) {
        // Over the limit, the rest of the pass would fail too. Anything else is about this person only.
        if (error instanceof DiscordError && error.status === 429) throw error;
        console.error("[discord] roles:", (error as Error).message);
      }
    }
  }

  private isRight(link: DiscordLink, payments: StoredPayment[], now: Date): boolean {
    if (isRemoved(link)) return false;
    if (!link.given) return !!link.triedAt && now.getTime() - link.triedAt.getTime() < TRY_AGAIN_MS;
    const { given } = link;
    const wanted = this.wanted(payments, now);
    return link.settled && wanted.length === given.length && wanted.every((role) => given.includes(role));
  }

  /** Waits as long as Discord asks for, outside the turn, so that nobody else waits for it. */
  private async patiently(work: () => Promise<void>): Promise<void> {
    for (let slowDowns = 0; ; slowDowns++) {
      try {
        return await work();
      } catch (error) {
        if (!(error instanceof DiscordError) || error.status !== 429 || slowDowns === SLOW_DOWNS) throw error;
        const wait = Math.min(MAX_WAIT_MS, error.retryAfterMs + 100);
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }
  }

  /** Makes the roles of one Discord account right, from what the database says when its turn comes. */
  private settle(discordId: string, now: Date): Promise<void> {
    return this.inTurn(discordId, async () => {
      const link = (await discordLinks().findOne({ discordId })) as DiscordLink | null;
      if (!link) return;
      if (isRemoved(link)) {
        // The roles go first: without the row nobody would know that they have to be taken back.
        if (link.given?.length && DISCORD.guild) await applyRoles(link, [], now);
        await discordLinks().deleteOne({ uid: link.uid, discordId });
      } else if (DISCORD.guild) {
        await applyRoles(link, this.wanted((await paymentsOf([link.uid])).get(link.uid) ?? [], now), now);
      }
    });
  }

  private wanted(payments: StoredPayment[], now: Date): string[] {
    return rolesFor(supporterAmount(payments, parseDate(this.adsSince), now));
  }

  /** One person now, from nothing: when somebody came back to the server, or just paid. Null without a link. */
  async refresh(uid: string, now = new Date()): Promise<{ inServer: boolean } | null> {
    const link = await discordLinks().findOne({ uid });
    if (!link) return null;
    await this.settle(link.discordId, now);
    return (await this.read(uid)).linked;
  }

  /** What the account page shows. */
  async read(uid: string) {
    const link = await discordLinks().findOne({ uid });
    return { linked: link ? { name: link.name, inServer: link.settled && link.given !== null } : null };
  }

  /** Joins the two accounts. Each of them leaves the one it had before. */
  async link(uid: string, token: unknown, now = new Date()) {
    const person = readDiscordToken(token);
    if (!person) throw new ApiError(400, "expired_link", "This link is no longer valid. Write /link to the bot again.");
    const own = await discordLinks().findOne({ uid });
    if (own && own.discordId !== person.id) await this.unlink({ uid });
    // The row of a Discord account goes from one account to the other with the roles that it holds.
    await this.inTurn(person.id, () =>
      discordLinks().updateOne(
        { discordId: person.id },
        { $set: { uid, name: person.name, linkedAt: now, settled: false }, $setOnInsert: { given: [], triedAt: null } },
        { upsert: true }
      )
    );
    await this.soon(person.id, now);
    return this.read(uid);
  }

  /** The account of the site that this Discord account belongs to. */
  async accountOf(discordId: string): Promise<string | null> {
    const link = await discordLinks().findOne({ discordId });
    return link && !isRemoved(link as DiscordLink) ? link.uid : null;
  }

  /** From here on the accounts are apart, whatever Discord answers: deleting an account must not depend on it. */
  async unlink(who: { uid: string } | { discordId: string }): Promise<boolean> {
    const link = (await discordLinks().findOne(who)) as DiscordLink | null;
    if (!link || isRemoved(link)) return false;
    await discordLinks().updateOne(
      { uid: link.uid, discordId: link.discordId },
      { $set: { uid: removedMark(link.discordId), name: "", settled: false } }
    );
    await this.soon(link.discordId, new Date());
    return true;
  }

  /** Somebody waits: what Discord does not do in this time, or refuses, the next pass does. */
  private async soon(discordId: string, now: Date): Promise<void> {
    const work = this.settle(discordId, now).catch((error) => console.error("[discord] roles:", (error as Error).message));
    await within(SOON_MS, work);
  }
}
