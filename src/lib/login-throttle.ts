/**
 * Slows down password guessing on the login form. Failed attempts are counted per
 * username and per client address; past the limit, logins are refused until the
 * window has passed. In memory, per server process: enough for a single shop server,
 * and a restart only resets the counters.
 */

export const MAX_FAILURES_PER_USERNAME = 5;
export const MAX_FAILURES_PER_CLIENT = 20;
export const FAILURE_WINDOW_MS = 15 * 60 * 1000;

interface Bucket {
  failures: number[];
}

const byUsername = new Map<string, Bucket>();
const byClient = new Map<string, Bucket>();

function recent(bucket: Bucket | undefined, now: number): number[] {
  return (bucket?.failures ?? []).filter((at) => now - at < FAILURE_WINDOW_MS);
}

function keyFor(username: string): string {
  return username.trim().toLowerCase();
}

/** Seconds until another attempt is allowed, or 0 when it's allowed now. */
export function loginRetryAfterSeconds(username: string, client: string, now = Date.now()): number {
  const checks: Array<[number[], number]> = [
    [recent(byUsername.get(keyFor(username)), now), MAX_FAILURES_PER_USERNAME],
    [recent(byClient.get(client), now), MAX_FAILURES_PER_CLIENT],
  ];
  let wait = 0;
  for (const [failures, limit] of checks) {
    if (failures.length >= limit) {
      const unlockAt = failures[failures.length - limit] + FAILURE_WINDOW_MS;
      wait = Math.max(wait, Math.ceil((unlockAt - now) / 1000));
    }
  }
  return wait;
}

export function recordLoginFailure(username: string, client: string, now = Date.now()): void {
  for (const [map, key] of [[byUsername, keyFor(username)], [byClient, client]] as const) {
    const failures = recent(map.get(key), now);
    failures.push(now);
    map.set(key, { failures });
  }
}

/** A successful login clears that username's failures (the client's count stays). */
export function recordLoginSuccess(username: string): void {
  byUsername.delete(keyFor(username));
}

/** For tests. */
export function resetLoginThrottle(): void {
  byUsername.clear();
  byClient.clear();
}
