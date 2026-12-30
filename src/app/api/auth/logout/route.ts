import { NextRequest, NextResponse } from 'next/server';
import { clearSessionCookie } from '@/lib/auth';
import { ApiResponse } from '@/types';

export async function POST(req: NextRequest) {
  const response = NextResponse.json<ApiResponse>({
    success: true,
    message: 'Signed out successfully.',
  });
  clearSessionCookie(response, req);
  return response;
}
