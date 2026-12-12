import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser, clearSessionCookie } from '@/lib/auth';
import { ApiResponse } from '@/types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const user = await getAuthUser(req);
  if (!user) {
    const res = NextResponse.json<ApiResponse>(
      { success: false, message: 'Not authenticated.' },
      { status: 401 }
    );
    clearSessionCookie(res);
    return res;
  }

  return NextResponse.json<ApiResponse>({
    success: true,
    message: 'Session active.',
    data: { user },
  });
}
