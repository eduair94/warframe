import axios from "axios";
import { ApiError } from "./params";

/**
 * Reads the site's own routes over loopback, the way the pages do, so an API call never starts its own walk over a
 * collection: it gets the copy that CacheService and the warmer keep ready.
 *
 * The big lists are 1 to 2.5 MB of JSON. Parsing one takes tens of milliseconds of the event loop, so the parsed copy
 * is kept for a minute. Records are shared between requests: nobody may change them.
 */
const KEEP_MS = 60_000;
const TIMEOUT_MS = 30_000;
/** Enough for the ten big lists plus a page of single items. */
const MAX_KEPT = 60;

export interface SiteReads {
  get<T = any>(path: string): Promise<T>;
}

export class LoopbackReads implements SiteReads {
  private kept = new Map<string, { value: Promise<any>; until: number }>();

  /** `origin`: the API itself, `http://127.0.0.1:<port>`. */
  constructor(private readonly origin: string) {}

  get<T = any>(path: string): Promise<T> {
    const now = Date.now();
    const hit = this.kept.get(path);
    if (hit && hit.until > now) return hit.value;
    const value = this.load(path);
    this.kept.delete(path);
    this.kept.set(path, { value, until: now + KEEP_MS });
    // A failure is not kept, or one slow answer would last a minute.
    value.catch(() => this.kept.get(path)?.value === value && this.kept.delete(path));
    while (this.kept.size > MAX_KEPT) this.kept.delete(this.kept.keys().next().value as string);
    return value;
  }

  private async load(path: string): Promise<any> {
    const { data } = await axios.get(`${this.origin}${path}`, { timeout: TIMEOUT_MS }).catch(() => {
      throw new ApiError(503, "unavailable", "This data is being rebuilt. Try again in a minute.");
    });
    // The site's routes answer 200 with `{ error }`, both for a missing record and for a database that is down.
    const failure = data === null || data === "" ? "empty" : typeof data?.error === "string" ? data.error : "";
    if (/connection|timed? ?out|cache|topology|ECONN/i.test(failure))
      throw new ApiError(503, "unavailable", "The data is not available right now. Try again in a minute.");
    if (failure) throw new ApiError(404, "not_found", "There is no such record.");
    return data;
  }
}
