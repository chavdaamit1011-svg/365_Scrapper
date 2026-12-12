import { NextRequest, NextResponse } from 'next/server';
import { redisQueue } from '@/lib/redisQueue';
import { getAuthUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await getAuthUser(req);
    if (!authUser) {
      return NextResponse.json(
        { success: false, message: 'Authentication required.' },
        { status: 401 }
      );
    }

    const { id } = await params;
    const job = await redisQueue.getJob(id);

    if (!job || (job.userId && job.userId !== authUser.id && authUser.role !== 'admin')) {
      return NextResponse.json(
        { success: false, message: `Job ${id} not found.` },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      job,
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err.message || 'Failed to fetch job' },
      { status: 500 }
    );
  }
}

