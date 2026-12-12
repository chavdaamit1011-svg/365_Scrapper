import { NextRequest, NextResponse } from 'next/server';
import { redisQueue } from '@/lib/redisQueue';
import { getAuthUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const authUser = await getAuthUser(req);
    if (!authUser) {
      return NextResponse.json(
        { success: false, message: 'Authentication required.' },
        { status: 401 }
      );
    }

    await redisQueue.setControlState('CANCELLED', authUser.id);
    const jobs = await redisQueue.getAllJobs(authUser.id);
    for (const j of jobs) {
      if (j.status === 'running' || j.status === 'queued') {
        await redisQueue.updateJobStatus(j.id, 'failed', {
          error: 'Cancelled by operator',
        });
      }
    }

    return NextResponse.json({
      success: true,
      message: 'All active crawl jobs cancelled successfully.',
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to cancel crawl jobs' },
      { status: 500 }
    );
  }
}

