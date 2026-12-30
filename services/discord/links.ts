import { DISCORD } from "../../app/app/utils/discord";
import { COLLECTIONS } from "../../constants";
import { adFreePeriod, parseDate, type StoredPayment } from "../adFreeRules";
import { collection } from "../collection";
import { ApiError } from "../publicApi/params";
import { discordCall, DiscordError, readDiscordToken } from "./api";

/** An account of the site and the Discord account that belongs to it. One of each. */
export interface DiscordLink {
  uid: string;
  discordId: string;
  name: string;
  linkedAt: Date;
  /** The roles that the bot gave and did not take back. Null: the person was not in the server at the last try. */
  given: string[] | null;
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
/** In place of the account, when Discord did not answer while the link was being removed: the next passes finish it. */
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

/** Gives and takes roles until the person has the wanted ones. Only our own roles are ever touched. */
async function applyRoles(link: DiscordLink, wanted: string[], now: Date): Promise<void> {
  const had = link.given ?? [];
  let given: string[] | null = [...had];
  try {
    for (const role of wanted.filter((one) => !had.includes(one))) {
      await discordCall("PUT", rolePath(link.discordId, role));
      given.push(role);
    }
    for (const role of had.filter((one) => !wanted.includes(one))) {
      await discordCall("DELETE", rolePath(link.discordId, role));
      given = given.filter((one) => one !== role);
    }
  } catch (error) {
    if (!(error instanceof DiscordError) || error.code !== NOT_IN_SERVER) throw error;
    // Who leaves the server loses its roles there.
    given = null;
  } finally {
    await discordLinks().updateOne({ uid: link.uid, discordId: link.discordId }, { $set: { given, triedAt: now } });
  }
}

const BATCH = 200;

export class DiscordRoles {
  private running = false;

  constructor(private readonly adsSince: string | undefined = process.env.ADS_LIVE_SINCE) {}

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
      if (isRemoved(link)) {
        await this.remove(link);
        continue;
      }
      if (!link.given && link.triedAt && now.getTime() - link.triedAt.getTime() < TRY_AGAIN_MS) continue;
      const wanted = this.wanted(payments.get(link.uid) ?? [], now);
      const given = link.given ?? [];
      if (link.given && wanted.length === given.length && wanted.every((role) => given.includes(role))) continue;
      try {
        await applyRoles(link, wanted, now);
      } catch (error) {
        // Over the limit, the rest of the pass would fail too. Anything else is about this person only.
        if (error instanceof DiscordError && error.status === 429) throw error;
        console.error("[discord] roles:", (error as Error).message);
      }
    }
  }

  private wanted(payments: StoredPayment[], now: Date): string[] {
    return rolesFor(supporterAmount(payments, parseDate(this.adsSince), now));
  }

  /** One person now, from nothing: after a new link, or when somebody came back to the server. */
  async refresh(uid: string, now = new Date()): Promise<{ inServer: boolean; amount: number } | null> {
    const link = await discordLinks().findOne({ uid });
    if (!link) return null;
    const payments = (await paymentsOf([uid])).get(uid) ?? [];
    const amount = supporterAmount(payments, parseDate(this.adsSince), now);
    if (!DISCORD.guild) return { inServer: false, amount };
    const wanted = rolesFor(amount);
    // What we believe was given may be gone: ask for all the wanted ones again. Giving one twice changes nothing.
    const stale = (link.given ?? []).filter((role) => !wanted.includes(role));
    await applyRoles({ ...link, given: stale }, wanted, now);
    return { inServer: (await discordLinks().findOne({ uid }))?.given !== null, amount };
  }

  /** What the account page shows. */
  async read(uid: string) {
    const link = await discordLinks().findOne({ uid });
    return { linked: link ? { name: link.name, inServer: link.given !== null } : null };
  }

  /** Joins the two accounts. Each of them leaves the one it had before. */
  async link(uid: string, token: unknown, now = new Date()) {
    const person = readDiscordToken(token);
    if (!person) throw new ApiError(400, "expired_link", "This link is no longer valid. Write /link to the bot again.");
    const before = await discordLinks()
      .find({ $or: [{ uid }, { discordId: person.id }] })
      .toArray();
    for (const old of before) if (old.uid !== uid || old.discordId !== person.id) await this.remove(old as DiscordLink);
    await discordLinks().updateOne(
      { uid },
      { $set: { discordId: person.id, name: person.name }, $setOnInsert: { linkedAt: now, given: [], triedAt: null } },
      { upsert: true }
    );
    // The accounts are joined also when Discord does not answer: the next pass gives the roles.
    await this.refresh(uid, now).catch((error) => console.error("[discord]", (error as Error).message));
    return this.read(uid);
  }

  /** Never fails because of Discord: deleting an account of the site must not depend on it. */
  private async remove(link: DiscordLink): Promise<void> {
    const row = { uid: link.uid, discordId: link.discordId };
    try {
      // The roles go first: without the row nobody would know that they have to be taken back.
      if (link.given?.length && DISCORD.guild) await applyRoles(link, [], new Date());
      await discordLinks().deleteOne(row);
    } catch (error) {
      console.error("[discord] unlink:", (error as Error).message);
      await discordLinks().updateOne(row, { $set: { uid: removedMark(link.discordId), name: "" } });
    }
  }

  /** The account of the site that this Discord account belongs to. */
  async accountOf(discordId: string): Promise<string | null> {
    const link = await discordLinks().findOne({ discordId });
    return link && !isRemoved(link as DiscordLink) ? link.uid : null;
  }

  async unlink(who: { uid: string } | { discordId: string }): Promise<boolean> {
    const link = await discordLinks().findOne(who);
    if (link) await this.remove(link as DiscordLink);
    return !!link;
  }
}
