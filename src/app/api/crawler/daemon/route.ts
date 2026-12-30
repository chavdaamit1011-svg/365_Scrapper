import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import {
  getDaemonStatus,
  startDaemon,
  enqueueDaemonTargets,
  pauseDaemon,
  resumeDaemon,
  stopDaemon,
  setDaemonContinuous,
  clearDaemonSession,
} from '@/lib/crawler/backgroundRunner';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const authUser = await getAuthUser(req);
  if (!authUser) {
    return NextResponse.json({ success: false, message: 'Authentication required.' }, { status: 401 });
  }

  const session = await getDaemonStatus(authUser.id);
  return NextResponse.json({ success: true, session });
}

export async function POST(req: NextRequest) {
  try {
    const authUser = await getAuthUser(req);
    if (!authUser) {
      return NextResponse.json({ success: false, message: 'Authentication required.' }, { status: 401 });
    }

    const body = await req.json();
    const { action, targets, isContinuous } = body;

    switch (action) {
      case 'start': {
        const session = await startDaemon(authUser.id, Array.isArray(targets) ? targets : [], isContinuous !== false);
        return NextResponse.json({ success: true, session });
      }
      case 'enqueue': {
        const session = await enqueueDaemonTargets(authUser.id, Array.isArray(targets) ? targets : []);
        return NextResponse.json({ success: true, session });
      }
      case 'pause': {
        const session = await pauseDaemon(authUser.id);
        return NextResponse.json({ success: true, session });
      }
      case 'resume': {
        const session = await resumeDaemon(authUser.id);
        return NextResponse.json({ success: true, session });
      }
      case 'stop': {
        const session = await stopDaemon(authUser.id);
        return NextResponse.json({ success: true, session });
      }
      case 'setContinuous': {
        const session = await setDaemonContinuous(authUser.id, Boolean(isContinuous));
        return NextResponse.json({ success: true, session });
      }
      case 'clear': {
        await clearDaemonSession(authUser.id);
        return NextResponse.json({ success: true });
      }
      default:
        return NextResponse.json({ success: false, message: `Unknown daemon action: ${action}` }, { status: 400 });
    }
  } catch (err: any) {
    console.error('[API /api/crawler/daemon] Error:', err);
    return NextResponse.json({ success: false, message: err?.message || 'Daemon control failed' }, { status: 500 });
  }
}
