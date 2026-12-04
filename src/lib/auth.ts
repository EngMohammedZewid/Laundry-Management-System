import { cookies } from 'next/headers';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { users } from '@/db/schema';
import { AUTH_COOKIE, TOKEN_LIFETIME_SECONDS, createToken, verifyToken, type UserRole } from '@/lib/auth-token';

export { createToken, verifyToken };
export type { UserRole };

export interface AuthUser {
  id: number;
  username: string;
  fullName: string;
  role: UserRole;
}

export interface JWTPayload extends AuthUser {
  exp?: number;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

/**
 * The signed-in user, or null. Besides checking the token's signature and expiry, the
 * user is read from the database, so a deactivated account loses access at once and a
 * role change applies on the next request, instead of when the 24-hour token expires.
 */
export async function getAuthUser(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(AUTH_COOKIE)?.value;
  if (!token) {
    return null;
  }

  const claims = await verifyToken(token);
  if (!claims) {
    return null;
  }

  const [user] = await db
    .select({ id: users.id, username: users.username, fullName: users.fullName, role: users.role, isActive: users.isActive })
    .from(users)
    .where(eq(users.id, claims.id))
    .limit(1);

  if (!user || !user.isActive) {
    return null;
  }

  return { id: user.id, username: user.username, fullName: user.fullName, role: user.role as UserRole };
}

export async function setAuthCookie(token: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(AUTH_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: TOKEN_LIFETIME_SECONDS,
    path: '/',
  });
}

export async function clearAuthCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(AUTH_COOKIE);
}

export function hasRole(user: AuthUser | null, allowedRoles: UserRole[]): boolean {
  if (!user) return false;
  return allowedRoles.includes(user.role);
}

export function isAdmin(user: AuthUser | null): boolean {
  return hasRole(user, ['admin']);
}

export function isManagerOrAbove(user: AuthUser | null): boolean {
  return hasRole(user, ['admin', 'manager']);
}
