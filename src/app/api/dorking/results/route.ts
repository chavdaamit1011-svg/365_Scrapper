/**
 * API Route: /api/dorking/results
 * GET: Filter and list discovered hostnames and subdomains
 */

import { NextRequest, NextResponse } from 'next/server';
import { DorkingPersistenceService } from '@/modules/dorking/services/persistence';
import { getAuthUser } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const authUser = await getAuthUser(req);
    if (!authUser) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const domain = searchParams.get('domain') || undefined;
    const provider = searchParams.get('provider') || undefined;
    const dnsStatus = searchParams.get('dnsStatus') || undefined;
    const search = searchParams.get('search') || undefined;

    const records = await DorkingPersistenceService.getRecords({
      userId: authUser.id,
      domain,
      provider,
      dnsStatus,
      search,
    });

    return NextResponse.json({ success: true, count: records.length, records });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to fetch discovered records' },
      { status: 500 }
    );
  }
}

