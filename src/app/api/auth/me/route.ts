import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, clearSessionCookie, signSessionToken, setSessionCookie } from '@/lib/auth';
import { ApiResponse } from '@/types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    const res = NextResponse.json<ApiResponse>(
      { success: false, message: 'Not authenticated.' },
      { status: 401 }
    );
    clearSessionCookie(res, req);
    return res;
  }

  // Sliding refresh: keep persistent session alive until user manually logs out
  const refreshedToken = signSessionToken(user);
  const res = NextResponse.json<ApiResponse>({
    success: true,
    message: 'Session active.',
    data: { user },
  });
  setSessionCookie(res, refreshedToken, req);
  return res;
}
