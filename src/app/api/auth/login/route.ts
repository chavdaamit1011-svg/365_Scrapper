import { NextRequest, NextResponse } from 'next/server';
import { db, comparePassword } from '@/lib/db';
import { signSessionToken, setSessionCookie } from '@/lib/auth';
import { ApiResponse } from '@/types';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { identifier, password } = body;

    if (!identifier || !password) {
      return NextResponse.json<ApiResponse>(
        {
          success: false,
          message: 'Username/Email/Phone number and Password are required.',
        },
        { status: 400 }
      );
    }

    // Only already-registered users in DB can sign in
    const user = await db.findByIdentifierAsync(identifier);

    if (!user) {
      return NextResponse.json<ApiResponse>(
        {
          success: false,
          message: 'No account found with this Username, Email, or Phone number.',
        },
        { status: 404 }
      );
    }

    if (!user.isActive) {
      return NextResponse.json<ApiResponse>(
        {
          success: false,
          message: 'This account has been deactivated. Please contact administrator.',
        },
        { status: 403 }
      );
    }

    // Verify Password
    const passwordMatches = await comparePassword(password, user.passwordHash);
    if (!passwordMatches) {
      return NextResponse.json<ApiResponse>(
        {
          success: false,
          message: 'Invalid password. Please check your credentials.',
        },
        { status: 401 }
      );
    }

    // Direct Login: Update last login and issue signed session cookie
    db.updateLastLogin(user.id);

    const userSummary = {
      id: user.id,
      username: user.username,
      phoneNumber: user.phoneNumber,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      createdAt: user.createdAt,
    };

    const token = signSessionToken(userSummary);

    const res = NextResponse.json<ApiResponse>({
      success: true,
      message: 'Authentication successful. Welcome to The Scrapper!',
      data: {
        user: userSummary,
        token,
      },
    });
    setSessionCookie(res, token, req);
    return res;
  } catch (error: any) {
    console.error('[API Auth Login Error]:', error);
    return NextResponse.json<ApiResponse>(
      {
        success: false,
        message: 'Internal server error while processing login.',
        error: error.message,
      },
      { status: 500 }
    );
  }
}
