import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { verifySubmittedOtpMongo } from '@/lib/otp';
import { signSessionToken, setSessionCookie, verifyOtpChallenge, OTP_CHALLENGE_COOKIE } from '@/lib/auth';
import { ApiResponse } from '@/types';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { email, otp, otpToken } = body;

    if (!email || !otp) {
      return NextResponse.json<ApiResponse>(
        {
          success: false,
          message: 'Email and 6-digit OTP code are required.',
        },
        { status: 400 }
      );
    }

    // Verify OTP against 60-second validity window (MongoDB + in-memory/file store + signed challenge token/cookie)
    let verifyResult = await verifySubmittedOtpMongo(email, otp);

    if (!verifyResult.success) {
      const challengeToken = otpToken || req.cookies.get(OTP_CHALLENGE_COOKIE)?.value;
      const challengeCheck = verifyOtpChallenge(challengeToken, email, otp);
      if (challengeCheck.valid) {
        verifyResult = { success: true, message: 'OTP verified successfully.' };
      } else if (challengeCheck.expired) {
        verifyResult = {
          success: false,
          isExpired: true,
          message: 'OTP has expired (60-second validity ended). Please request a new one.',
        };
      } else if (challengeCheck.reason === 'wrong_code') {
        verifyResult = {
          success: false,
          message: 'Invalid OTP code. Please check your email and try again.',
        };
      }
    }

    if (!verifyResult.success) {
      return NextResponse.json<ApiResponse>(
        {
          success: false,
          message: verifyResult.message,
          meta: { isExpired: verifyResult.isExpired },
        },
        { status: verifyResult.isExpired ? 410 : 400 }
      );
    }

    // Find user to build session
    const user = db.findByEmail(email);
    if (!user) {
      return NextResponse.json<ApiResponse>(
        { success: false, message: 'User record not found.' },
        { status: 404 }
      );
    }

    // Update last login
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

    const response = NextResponse.json<ApiResponse>({
      success: true,
      message: 'Authentication successful. Welcome to The screpper!',
      data: {
        user: userSummary,
        token,
      },
    });
    setSessionCookie(response, token);
    response.cookies.set(OTP_CHALLENGE_COOKIE, '', {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 0,
    });
    return response;
  } catch (error: any) {
    console.error('[API Auth Verify OTP Error]:', error);
    return NextResponse.json<ApiResponse>(
      {
        success: false,
        message: 'Internal server error verifying OTP.',
        error: error.message,
      },
      { status: 500 }
    );
  }
}

