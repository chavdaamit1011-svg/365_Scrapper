/**
 * API Route: /api/dorking/stats
 * GET: Aggregated overview metrics and provider statistics
 */

import { NextRequest, NextResponse } from 'next/server';
import { DorkingPersistenceService } from '@/modules/dorking/services/persistence';
import { DorkingDiscoveryEngine } from '@/modules/dorking/engine/discoveryEngine';
import { getAuthUser } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const authUser = await getAuthUser(req);
    if (!authUser) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const stats = await DorkingPersistenceService.getOverviewStats(authUser.id);
    const engine = DorkingDiscoveryEngine.getInstance();
    const availableProviders = engine.getSearchManager().getAvailableProviders();

    return NextResponse.json({
      success: true,
      stats,
      availableProviders,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to fetch dorking stats' },
      { status: 500 }
    );
  }
}

