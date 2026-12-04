import { SignJWT, jwtVerify } from 'jose';

/**
 * Signing and verifying login tokens. No database or cookie access, so the request
 * proxy (src/proxy.ts) can use it as well as the API routes.
 */

export type UserRole = 'admin' | 'manager' | 'cashier' | 'worker';

export interface TokenUser {
  id: number;
  username: string;
  fullName: string;
  role: UserRole;
}

export const AUTH_COOKIE = 'auth-token';
export const TOKEN_LIFETIME_SECONDS = 60 * 60 * 24;
export const MIN_SECRET_LENGTH = 32;

// Only for local development without a JWT_SECRET; production refuses to run without one.
const DEVELOPMENT_FALLBACK_SECRET = 'development-only-secret-do-not-use-in-production';

let warnedAboutFallback = false;
let cachedKey: Uint8Array | null = null;

/**
 * The key that signs tokens. In production JWT_SECRET must be set and at least
 * MIN_SECRET_LENGTH characters, otherwise this throws: a guessable secret would let
 * anyone forge an admin login. Checked on first use rather than at import, so a build
 * without the variable still works.
 */
export function getJwtSecretKey(): Uint8Array {
  if (cachedKey) return cachedKey;

  const secret = process.env.JWT_SECRET?.trim() ?? '';
  if (secret.length >= MIN_SECRET_LENGTH) {
    cachedKey = new TextEncoder().encode(secret);
    return cachedKey;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      `JWT_SECRET must be set to at least ${MIN_SECRET_LENGTH} random characters in production. See .env.example.`
    );
  }

  if (!warnedAboutFallback) {
    warnedAboutFallback = true;
    console.warn(
      `[auth] JWT_SECRET is ${secret ? 'shorter than ' + MIN_SECRET_LENGTH + ' characters' : 'not set'}; using a development-only secret. Set it in .env.development.local.`
    );
  }
  cachedKey = new TextEncoder().encode(DEVELOPMENT_FALLBACK_SECRET);
  return cachedKey;
}

export async function createToken(user: TokenUser): Promise<string> {
  return new SignJWT({ id: user.id, username: user.username, fullName: user.fullName, role: user.role })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${TOKEN_LIFETIME_SECONDS}s`)
    .sign(getJwtSecretKey());
}

/** The user a valid, unexpired token was issued to; null for anything else. */
export async function verifyToken(token: string): Promise<TokenUser | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecretKey(), { algorithms: ['HS256'] });
    const id = Number(payload.id);
    if (!Number.isInteger(id) || id <= 0 || typeof payload.username !== 'string' || typeof payload.role !== 'string') {
      return null;
    }
    return {
      id,
      username: payload.username,
      fullName: typeof payload.fullName === 'string' ? payload.fullName : payload.username,
      role: payload.role as UserRole,
    };
  } catch {
    return null;
  }
}
