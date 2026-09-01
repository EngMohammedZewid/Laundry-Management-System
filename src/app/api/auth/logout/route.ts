import { NextRequest, NextResponse } from 'next/server';
import { clearAuthCookie, getAuthUser } from '@/lib/auth';
import { db } from '@/db';
import { activityLogs } from '@/db/schema';

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser();
    
    if (user) {
      // Log activity
      await db.insert(activityLogs).values({
        userId: user.id,
        action: 'logout',
        entityType: 'user',
        entityId: user.id,
        details: { username: user.username },
        ipAddress: request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
      });
    }

    await clearAuthCookie();

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Logout error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
