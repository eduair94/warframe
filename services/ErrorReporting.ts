import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as Sentry from '@sentry/node';

/**
 * Backend errors to Sentry (API and live feed). Inert unless SENTRY_DSN is set,
 * which only ecosystem.config.js (production) does.
 *
 * The route wrappers in Express/Express.ts turn a failed handler into a
 * `{ error }` JSON with status 200, so without this a broken endpoint is only
 * visible to whoever opens it.
 */

const REPEAT_MS = 60 * 60 * 1000;
const MAX_PER_HOUR = 20;
/** A visitor asked for something that does not exist: an answer, not a failure. */
const EXPECTED = /not found|^Not a set|^unknown section|token expired|unauthorized/i;

/** Lets each distinct error through once an hour, and at most `max` in that hour. */
export function createReportGate(max: number = MAX_PER_HOUR, repeatMs: number = REPEAT_MS) {
  let seen = new Set<string>();
  let windowStart = 0;
  return (key: string, now: number = Date.now()): boolean => {
    if (now - windowStart >= repeatMs) {
      windowStart = now;
      seen = new Set();
    }
    if (seen.has(key) || seen.size >= max) return false;
    seen.add(key);
    return true;
  };
}

/** Connection strings, query strings, e-mails and tokens never leave the server. */
export function scrubMessage(text: string): string {
  return text
    .replace(/\b(\w+:\/\/)[^\s/@]+@/g, '$1[credentials]@')
    .replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"')]*/gi, '$1')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]')
    .replace(/\b[\w-]{20,}\.[\w-]{20,}\.[\w-]{10,}\b/g, '[token]')
    .slice(0, 500);
}

export function isExpectedError(error: unknown): boolean {
  return EXPECTED.test(String((error as Error)?.message ?? error));
}

/**
 * One fatal report an hour per service. pm2 restarts a crashed process at once, so
 * a crash loop would empty the shared Sentry quota; the in-memory gate dies with it.
 */
export function allowFatal(file: string, now: number = Date.now(), repeatMs: number = REPEAT_MS): boolean {
  try {
    if (now - fs.statSync(file).mtimeMs < repeatMs) return false;
  } catch {
    // No file yet: first fatal error on this machine.
  }
  try {
    fs.writeFileSync(file, '');
  } catch {
    // Read-only temp folder: a repeated report is better than none.
  }
  return true;
}

let enabled = false;
const allow = createReportGate();

export function startErrorReporting(service: string, dsn: string | undefined = process.env.SENTRY_DSN): void {
  if (!dsn || enabled) return;
  const fatalFile = path.join(os.tmpdir(), `warframe-${service}-last-fatal-report`);
  Sentry.init({
    dsn,
    environment: 'production',
    initialScope: { tags: { runtime: service } },
    // Errors only, no instrumentation. An uncaught error is reported and then ends the
    // process as Node does by default (pm2 restarts it). Unhandled rejections reach the
    // same handler through Node itself; the SDK's own integration for them would keep
    // the process alive on some errors, such as AbortError.
    defaultIntegrations: false,
    enableRuntimeChannelInjection: false,
    integrations: [
      Sentry.linkedErrorsIntegration(),
      Sentry.dedupeIntegration(),
      Sentry.onUncaughtExceptionIntegration(),
    ],
    // SDK v11 collects request, user and query data unless told not to.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { request: false, response: false },
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    },
    beforeSend(event) {
      const fatal = event.exception?.values?.some((value) => value.mechanism?.handled === false);
      if (fatal && !allowFatal(fatalFile)) return null;
      delete event.user;
      delete event.request;
      delete event.breadcrumbs;
      delete event.server_name;
      delete event.extra; // the SDK copies a thrown plain object here, whatever it holds
      if (event.message) event.message = scrubMessage(event.message);
      for (const value of event.exception?.values ?? []) {
        if (value.value) value.value = scrubMessage(value.value);
      }
      return event;
    },
  });
  enabled = true;
}

/** Report an error that is about to end the process, and wait until it has left. */
export async function reportFatal(error: unknown): Promise<void> {
  if (!enabled) return;
  Sentry.captureException(error, { mechanism: { handled: false, type: 'generic' } });
  await Sentry.flush(2000);
}

/** Report a handled failure. `route` is the registered pattern, never the visitor's URL. */
export function reportError(error: unknown, route: string): void {
  if (!enabled || isExpectedError(error)) return;
  const key = `${route} ${String((error as Error)?.message ?? error).replace(/\d+/g, '#').slice(0, 200)}`;
  if (!allow(key)) return;
  Sentry.captureException(error, { tags: { route } });
}
