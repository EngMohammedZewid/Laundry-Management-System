import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db';
import { users, activityLogs } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { verifyPassword, createToken, setAuthCookie } from '@/lib/auth';
import { loginRetryAfterSeconds, recordLoginFailure, recordLoginSuccess } from '@/lib/login-throttle';
import { detectRequestLocale } from '@/lib/request-locale';

const INVALID_CREDENTIALS = { ar: 'اسم المستخدم أو كلمة المرور غير صحيحة', en: 'Invalid credentials' };

function clientAddress(request: NextRequest): string {
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'local';
}

export async function POST(request: NextRequest) {
  try {
    const locale = detectRequestLocale(request);
    const body = await request.json().catch(() => null);
    const username = typeof body?.username === 'string' ? body.username.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const client = clientAddress(request);

    if (!username || !password) {
      return NextResponse.json(
        { error: 'Username and password are required' },
        { status: 400 }
      );
    }

    // Too many recent failures for this username or this client: refuse before checking.
    const retryAfter = loginRetryAfterSeconds(username, client);
    if (retryAfter > 0) {
      const minutes = Math.ceil(retryAfter / 60);
      return NextResponse.json(
        {
          error: locale === 'ar'
            ? `محاولات دخول غلط كتير. حاول تاني بعد ${minutes} دقيقة.`
            : `Too many failed sign-in attempts. Try again in ${minutes} minutes.`,
          retryAfter,
        },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } }
      );
    }

    // Find user
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.username, username))
      .limit(1);

    if (!user || !user.isActive) {
      recordLoginFailure(username, client);
      return NextResponse.json({ error: INVALID_CREDENTIALS[locale] }, { status: 401 });
    }

    // Verify password
    const isValid = await verifyPassword(password, user.password);
    if (!isValid) {
      recordLoginFailure(username, client);
      return NextResponse.json({ error: INVALID_CREDENTIALS[locale] }, { status: 401 });
    }

    recordLoginSuccess(username);

    // Create token
    const token = await createToken({
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role as any,
    });

    // Set cookie
    await setAuthCookie(token);

    // Log activity
    await db.insert(activityLogs).values({
      userId: user.id,
      action: 'login',
      entityType: 'user',
      entityId: user.id,
      details: { username: user.username },
      ipAddress: request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown',
      userAgent: request.headers.get('user-agent') || 'unknown',
    });

    return NextResponse.json({
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        role: user.role,
      },
    });
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
