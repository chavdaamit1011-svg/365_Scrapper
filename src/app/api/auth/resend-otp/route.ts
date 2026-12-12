import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createAndStoreOtpMongo } from '@/lib/otp';
import { sendOtpEmail } from '@/lib/email';
import { signOtpChallenge, OTP_CHALLENGE_COOKIE } from '@/lib/auth';
import { ApiResponse } from '@/types';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { email } = body;

    if (!email) {
      return NextResponse.json<ApiResponse>(
        { success: false, message: 'Email address is required to resend OTP.' },
        { status: 400 }
      );
    }

    const user = db.findByEmail(email);
    if (!user) {
      return NextResponse.json<ApiResponse>(
        { success: false, message: 'No registered user found with this email.' },
        { status: 404 }
      );
    }

    // Generate fresh OTP with strict 60s validity
    const otpResult = await createAndStoreOtpMongo(user.id, user.email, 60);

    const emailResult = await sendOtpEmail({
      to: user.email,
      otp: otpResult.code,
      username: user.username,
      expirySeconds: 60,
    });

    const challengeToken = signOtpChallenge(user.email, otpResult.code, 60);
    const res = NextResponse.json<ApiResponse>({
      success: true,
      message: `Fresh verification code sent to ${otpResult.maskedEmail}. Valid for 60 seconds.`,
      data: {
        expirySeconds: 60,
        expiresAt: otpResult.expiresAt,
        otpToken: challengeToken,
      },
    });
    res.cookies.set(OTP_CHALLENGE_COOKIE, challengeToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 90,
    });
    return res;
  } catch (error: any) {
    console.error('[API Auth Resend OTP Error]:', error);
    return NextResponse.json<ApiResponse>(
      { success: false, message: 'Failed to resend verification code.', error: error.message },
      { status: 500 }
    );
  }
}

