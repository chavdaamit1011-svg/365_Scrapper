import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import {
  validateUsername,
  validatePhoneNumber,
  validatePassword,
  validateEmail,
} from '@/lib/validations';
import { ApiResponse, UserSummary } from '@/types';

// GET /api/users - Return list of users (admin/manager sees all; standard user sees own profile)
export async function GET(req: NextRequest) {
  try {
    const authUser = await getAuthUser(req);
    if (!authUser) {
      return NextResponse.json<ApiResponse>(
        { success: false, message: 'Authentication required.' },
        { status: 401 }
      );
    }

    if (authUser.role === 'admin' || authUser.role === 'manager') {
      const users = await db.getAllSummariesAsync();
      return NextResponse.json<ApiResponse<UserSummary[]>>({
        success: true,
        message: 'Users retrieved successfully.',
        data: users,
      });
    }

    return NextResponse.json<ApiResponse<UserSummary[]>>({
      success: true,
      message: 'User profile retrieved.',
      data: [authUser],
    });
  } catch (error: any) {
    console.error('[API Users GET Error]:', error);
    return NextResponse.json<ApiResponse>(
      { success: false, message: 'Failed to retrieve users.', error: error.message },
      { status: 500 }
    );
  }
}

// POST /api/users - Create new user (admin only)
export async function POST(req: NextRequest) {
  try {
    const authUser = await getAuthUser(req);
    if (!authUser) {
      return NextResponse.json<ApiResponse>(
        { success: false, message: 'Authentication required.' },
        { status: 401 }
      );
    }
    if (authUser.role !== 'admin') {
      return NextResponse.json<ApiResponse>(
        { success: false, message: 'Only administrators can create operator accounts.' },
        { status: 403 }
      );
    }

    const existingUsers = await db.getAllSummariesAsync();
    if (existingUsers.length >= 2) {
      return NextResponse.json<ApiResponse>(
        {
          success: false,
          message: 'Maximum limit of 2 operator accounts reached. Delete the secondary user first to create a new one.',
        },
        { status: 403 }
      );
    }
    const body = await req.json();
    const { username, phoneNumber, email, password, role } = body;

    // 1. Strict Username Validation
    const usernameValidation = validateUsername(username);
    if (!usernameValidation.isValid) {
      return NextResponse.json<ApiResponse>(
        { success: false, message: usernameValidation.error || 'Invalid username.' },
        { status: 400 }
      );
    }

    // 2. Strict Phone Number Validation
    const phoneValidation = validatePhoneNumber(phoneNumber);
    if (!phoneValidation.isValid) {
      return NextResponse.json<ApiResponse>(
        { success: false, message: phoneValidation.error || 'Invalid phone number.' },
        { status: 400 }
      );
    }

    // 3. Strict Email Validation
    const emailValidation = validateEmail(email);
    if (!emailValidation.isValid) {
      return NextResponse.json<ApiResponse>(
        { success: false, message: emailValidation.error || 'Invalid email address.' },
        { status: 400 }
      );
    }

    // 4. Strict Password Validation (Capital, Small, Number, Special Character, Min 8)
    const passwordValidation = validatePassword(password);
    if (!passwordValidation.isValid) {
      return NextResponse.json<ApiResponse>(
        {
          success: false,
          message: `Password does not meet strict security criteria: ${passwordValidation.errors.join(' ')}`,
          meta: { passwordErrors: passwordValidation.errors },
        },
        { status: 400 }
      );
    }

    // Create user in DB
    const result = await db.createUser({
      username: usernameValidation.normalized!,
      phoneNumber: phoneValidation.normalized!,
      email: emailValidation.normalized!,
      passwordPlain: password,
      role: role || 'user',
    });

    if (result.error) {
      return NextResponse.json<ApiResponse>(
        { success: false, message: result.error },
        { status: 409 }
      );
    }

    return NextResponse.json<ApiResponse<UserSummary>>(
      {
        success: true,
        message: `User "${result.user?.username}" created successfully! They can now log in.`,
        data: result.user,
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error('[API Users POST Error]:', error);
    return NextResponse.json<ApiResponse>(
      { success: false, message: 'Failed to create user.', error: error.message },
      { status: 500 }
    );
  }
}

