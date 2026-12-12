/**
 * API Route: /api/dorking/jobs/[id]
 * GET: Retrieve specific Dorking Job status and execution logs
 */

import { NextRequest, NextResponse } from 'next/server';
import { DorkingDiscoveryEngine } from '@/modules/dorking/engine/discoveryEngine';
import { getAuthUser } from '@/lib/auth';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await getAuthUser(req);
    if (!authUser) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const { id } = await params;
    const engine = DorkingDiscoveryEngine.getInstance();
    const job = await engine.getJob(id);

    if (!job || ((job.userId || 'usr_fixed_jon') !== authUser.id && authUser.role !== 'admin')) {
      return NextResponse.json(
        { error: `Job with ID '${id}' not found` },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, job });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to fetch job details' },
      { status: 500 }
    );
  }
}
