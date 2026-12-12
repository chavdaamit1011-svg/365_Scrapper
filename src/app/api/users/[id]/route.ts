import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { ApiResponse } from '@/types';

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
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
        { success: false, message: 'Only administrators can delete user accounts.' },
        { status: 403 }
      );
    }

    const { id } = await context.params;

    if (!id) {
      return NextResponse.json<ApiResponse>(
        { success: false, message: 'User ID is required.' },
        { status: 400 }
      );
    }

    if (id === 'usr_fixed_jon' || id === authUser.id) {
      return NextResponse.json<ApiResponse>(
        { success: false, message: 'Primary or currently signed-in operator cannot be deleted.' },
        { status: 403 }
      );
    }

    const deleted = db.deleteUser(id);
    if (!deleted) {
      return NextResponse.json<ApiResponse>(
        { success: false, message: 'User not found or already deleted.' },
        { status: 404 }
      );
    }

    return NextResponse.json<ApiResponse>({
      success: true,
      message: 'User deleted successfully.',
    });
  } catch (error: any) {
    console.error('[API Users DELETE Error]:', error);
    return NextResponse.json<ApiResponse>(
      { success: false, message: 'Failed to delete user.', error: error.message },
      { status: 500 }
    );
  }
}

