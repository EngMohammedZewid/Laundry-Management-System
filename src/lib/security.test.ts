import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FAILURE_WINDOW_MS,
  MAX_FAILURES_PER_CLIENT,
  MAX_FAILURES_PER_USERNAME,
  loginRetryAfterSeconds,
  recordLoginFailure,
  recordLoginSuccess,
  resetLoginThrottle,
} from './login-throttle';

describe('login throttle', () => {
  beforeEach(() => resetLoginThrottle());

  it('blocks a username after too many failures, case-insensitively, until the window passes', () => {
    const start = 1_000_000;
    for (let i = 0; i < MAX_FAILURES_PER_USERNAME; i++) recordLoginFailure(i % 2 ? 'Admin' : 'admin ', `10.0.0.${i}`, start + i);
    expect(loginRetryAfterSeconds('ADMIN', '10.9.9.9', start + 10)).toBeGreaterThan(0);
    expect(loginRetryAfterSeconds('cashier', '10.9.9.9', start + 10)).toBe(0);
    expect(loginRetryAfterSeconds('admin', '10.9.9.9', start + FAILURE_WINDOW_MS + 10)).toBe(0);
  });

  it('allows one attempt fewer than the limit', () => {
    for (let i = 0; i < MAX_FAILURES_PER_USERNAME - 1; i++) recordLoginFailure('admin', 'pc', 1000 + i);
    expect(loginRetryAfterSeconds('admin', 'pc', 2000)).toBe(0);
  });

  it('blocks a client that guesses across many usernames', () => {
    for (let i = 0; i < MAX_FAILURES_PER_CLIENT; i++) recordLoginFailure(`user${i}`, 'attacker', 5000 + i);
    expect(loginRetryAfterSeconds('someone-new', 'attacker', 6000)).toBeGreaterThan(0);
    expect(loginRetryAfterSeconds('someone-new', 'shop-pc', 6000)).toBe(0);
  });

  it('clears a username on a successful login', () => {
    for (let i = 0; i < MAX_FAILURES_PER_USERNAME; i++) recordLoginFailure('admin', 'pc', 1000 + i);
    recordLoginSuccess('admin');
    expect(loginRetryAfterSeconds('admin', 'other-pc', 2000)).toBe(0);
  });
});

describe('login token secret', () => {
  const original = { secret: process.env.JWT_SECRET, env: process.env.NODE_ENV };

  afterEach(() => {
    process.env.JWT_SECRET = original.secret;
    (process.env as Record<string, string | undefined>).NODE_ENV = original.env;
    vi.resetModules();
  });

  it('refuses to sign tokens in production without a long enough secret', async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    process.env.JWT_SECRET = 'short';
    vi.resetModules();
    const { createToken } = await import('./auth-token');
    await expect(createToken({ id: 1, username: 'admin', fullName: 'Admin', role: 'admin' })).rejects.toThrow(/JWT_SECRET/);
  });

  it('round-trips a token with a real secret and rejects one signed with another secret', async () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
    process.env.JWT_SECRET = 'a'.repeat(40);
    vi.resetModules();
    const first = await import('./auth-token');
    const token = await first.createToken({ id: 7, username: 'cashier', fullName: 'Cashier', role: 'cashier' });
    expect(await first.verifyToken(token)).toEqual({ id: 7, username: 'cashier', fullName: 'Cashier', role: 'cashier' });
    expect(await first.verifyToken(token + 'x')).toBeNull();

    process.env.JWT_SECRET = 'b'.repeat(40);
    vi.resetModules();
    const second = await import('./auth-token');
    expect(await second.verifyToken(token)).toBeNull();
  });
});
