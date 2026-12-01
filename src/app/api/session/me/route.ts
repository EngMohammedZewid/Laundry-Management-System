import { GET as authMe } from '@/app/api/auth/me/route';

export async function GET() {
  return authMe();
}
