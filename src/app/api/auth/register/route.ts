import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createAndStoreOtp } from '@/lib/otp';
import { sendOtpEmail } from '@/lib/email';
import {
  validateUsername,
  validatePhoneNumber,
  validateEmail,
  validatePassword,
} from '@/lib/validations';
import { ApiResponse } from '@/types';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { username, phoneNumber, email, password } = body;

    const usernameCheck = validateUsername(username);
    if (!usernameCheck.isValid) {
      return NextResponse.json<ApiResponse>(
        { success: false, message: usernameCheck.error || 'Invalid username.' },
        { status: 400 }
      );
    }

    const phoneCheck = validatePhoneNumber(phoneNumber);
    if (!phoneCheck.isValid) {
      return NextResponse.json<ApiResponse>(
        { success: false, message: phoneCheck.error || 'Invalid phone number.' },
        { status: 400 }
      );
    }

    const emailCheck = validateEmail(email);
    if (!emailCheck.isValid) {
      return NextResponse.json<ApiResponse>(
        { success: false, message: emailCheck.error || 'Invalid email address.' },
        { status: 400 }
      );
    }

    const passwordCheck = validatePassword(password);
    if (!passwordCheck.isValid) {
      return NextResponse.json<ApiResponse>(
        {
          success: false,
          message: `Password does not meet security criteria: ${passwordCheck.errors.join(' ')}`,
          meta: { passwordErrors: passwordCheck.errors },
        },
        { status: 400 }
      );
    }

    const created = await db.createUser({
      username: usernameCheck.normalized!,
      phoneNumber: phoneCheck.normalized!,
      email: emailCheck.normalized!,
      passwordPlain: password,
      role: 'user',
    });

    if (created.error || !created.user) {
      return NextResponse.json<ApiResponse>(
        { success: false, message: created.error || 'Failed to register user.' },
        { status: 409 }
      );
    }

    const otpResult = createAndStoreOtp(created.user.id, created.user.email, 60);
    const emailResult = await sendOtpEmail({
      to: created.user.email,
      otp: otpResult.code,
      username: created.user.username,
      expirySeconds: 60,
    });

    return NextResponse.json<ApiResponse>(
      {
        success: true,
        message: `Account created! Verification code sent to ${otpResult.maskedEmail}.`,
        data: {
          userId: created.user.id,
          email: created.user.email,
          maskedEmail: otpResult.maskedEmail,
          expirySeconds: 60,
          expiresAt: otpResult.expiresAt,
          devPreviewOtp: emailResult.preview ? otpResult.code : undefined,
        },
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error('[API Auth Register Error]:', error);
    return NextResponse.json<ApiResponse>(
      { success: false, message: 'Internal server error during registration.', error: error.message },
      { status: 500 }
    );
  }
}
