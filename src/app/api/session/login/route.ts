import type { NextRequest } from 'next/server';
import { POST as authLogin } from '@/app/api/auth/login/route';

export async function POST(request: NextRequest) {
  return authLogin(request);
}
