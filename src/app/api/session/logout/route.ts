import type { NextRequest } from 'next/server';
import { POST as authLogout } from '@/app/api/auth/logout/route';

export async function POST(request: NextRequest) {
  return authLogout(request);
}
