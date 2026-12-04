import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { AUTH_COOKIE, verifyToken } from '@/lib/auth-token';

/**
 * First line of defence: every page and API request needs a valid, unexpired login
 * token, except the few public paths below. This only checks the token's signature;
 * each API route still checks the user against the database and enforces its own role
 * rules (see getAuthUser in src/lib/auth.ts).
 */

const PUBLIC_PATHS = new Set([
  '/',
  '/login',
  '/api/auth/login',
  '/api/session/login',
  '/api/auth/logout',
  '/api/session/logout',
  '/api/health',
]);

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (PUBLIC_PATHS.has(pathname)) {
    return NextResponse.next();
  }

  const token = request.cookies.get(AUTH_COOKIE)?.value;
  const user = token ? await verifyToken(token) : null;
  if (user) {
    return NextResponse.next();
  }

  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const loginUrl = new URL('/login', request.url);
  const response = NextResponse.redirect(loginUrl);
  // A token that no longer verifies (expired, or signed with an old secret) is removed.
  if (token) response.cookies.delete(AUTH_COOKIE);
  return response;
}

export const config = {
  // Everything except Next.js internals and static files.
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp|css|js|map|txt)$).*)'],
};
