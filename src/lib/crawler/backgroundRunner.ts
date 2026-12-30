import { connectMongo } from '../mongodb';
import { crawlDomain } from './crawlerEngine';
import { discoverTldRootDomains } from './tldDiscovery';

export type DaemonStatusType = 'IDLE' | 'RUNNING' | 'PAUSED' | 'COMPLETED';

export interface DaemonTargetItem {
  id: string;
  domain: string;
  type?: 'domain' | 'tld_zone' | 'subdomain';
  status?: 'pending' | 'crawling' | 'paused' | 'completed' | 'cancelled' | 'failed';
}

export interface CrawlerSessionDoc {
  userId: string;
  status: DaemonStatusType;
  targets: DaemonTargetItem[];
  cycleCount: number;
  processedTargets: number;
  totalTargets: number;
  currentTargetName: string | null;
  activePhase: string;
  progressPercent: number;
  startedAtMs: number | null;
  pausedElapsedSeconds: number;
  isContinuous: boolean;
  activeTargetResult: {
    subdomains: number;
    emails: number;
    phones: number;
    pages: number;
  } | null;
  zoneTotalRootDomains: number;
  zoneScannedDomains: number;
  updatedAt: string;
}

const COLLECTION_NAME = 'crawler_sessions';

const globalForDaemon = global as unknown as {
  activeDaemonLoops?: Map<string, boolean>;
  bootResumed?: boolean;
};

const activeLoops = globalForDaemon.activeDaemonLoops || new Map<string, boolean>();
globalForDaemon.activeDaemonLoops = activeLoops;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildDefaultSession(userId: string): CrawlerSessionDoc {
  return {
    userId,
    status: 'IDLE',
    targets: [],
    cycleCount: 1,
    processedTargets: 0,
    totalTargets: 0,
    currentTargetName: null,
    activePhase: 'Standby',
    progressPercent: 0,
    startedAtMs: null,
    pausedElapsedSeconds: 0,
    isContinuous: true,
    activeTargetResult: null,
    zoneTotalRootDomains: 0,
    zoneScannedDomains: 0,
    updatedAt: new Date().toISOString(),
  };
}

async function getSessionDoc(userId: string): Promise<CrawlerSessionDoc> {
  try {
    const conn = await connectMongo();
    if (conn?.connection?.db) {
      const doc = await conn.connection.db.collection(COLLECTION_NAME).findOne({ userId });
      if (doc) {
        return doc as unknown as CrawlerSessionDoc;
      }
    }
  } catch (err) {
    console.warn('[BackgroundRunner] getSessionDoc error:', err);
  }
  return buildDefaultSession(userId);
}

async function saveSessionDoc(userId: string, patch: Partial<CrawlerSessionDoc>): Promise<CrawlerSessionDoc> {
  const current = await getSessionDoc(userId);
  const next: CrawlerSessionDoc = {
    ...current,
    ...patch,
    userId,
    updatedAt: new Date().toISOString(),
  };
  try {
    const conn = await connectMongo();
    if (conn?.connection?.db) {
      const { _id, ...toSave } = next as any;
      await conn.connection.db.collection(COLLECTION_NAME).updateOne(
        { userId },
        { $set: toSave },
        { upsert: true }
      );
    }
  } catch (err) {
    console.warn('[BackgroundRunner] saveSessionDoc error:', err);
  }
  return next;
}

export function computeElapsedSeconds(session: CrawlerSessionDoc): number {
  const base = session.pausedElapsedSeconds || 0;
  if (session.status === 'RUNNING' && session.startedAtMs) {
    return base + Math.max(0, Math.floor((Date.now() - session.startedAtMs) / 1000));
  }
  return base;
}

async function ensureBootResume(): Promise<void> {
  if (globalForDaemon.bootResumed) return;
  globalForDaemon.bootResumed = true;
  try {
    const conn = await connectMongo();
    if (!conn?.connection?.db) return;
    const runningDocs = await conn.connection.db
      .collection(COLLECTION_NAME)
      .find({ status: 'RUNNING' })
      .toArray();
    for (const d of runningDocs) {
      const uid = String(d.userId || '');
      if (uid && !activeLoops.get(uid)) {
        console.log(`[BackgroundRunner] Auto-resuming 24/7 crawler daemon for user: ${uid}`);
        void runDaemonLoop(uid);
      }
    }
  } catch {}
}

async function runDaemonLoop(userId: string): Promise<void> {
  if (activeLoops.get(userId)) return;
  activeLoops.set(userId, true);

  try {
    while (true) {
      const session = await getSessionDoc(userId);

      if (session.status === 'IDLE' || session.status === 'COMPLETED') {
        break;
      }

      if (session.status === 'PAUSED') {
        await sleep(1500);
        continue;
      }

      const targets = Array.isArray(session.targets) ? [...session.targets] : [];
      if (targets.length === 0) {
        await saveSessionDoc(userId, {
          status: 'COMPLETED',
          currentTargetName: null,
          activePhase: 'All targets completed',
          progressPercent: 100,
          pausedElapsedSeconds: computeElapsedSeconds(session),
          startedAtMs: null,
        });
        break;
      }

      let nextTargetIdx = targets.findIndex((t) => !t.status || t.status === 'pending' || t.status === 'crawling');

      if (nextTargetIdx === -1) {
        if (session.isContinuous) {
          const nextCycle = (session.cycleCount || 1) + 1;
          const resetTargets = targets.map((t) => ({ ...t, status: 'pending' as const }));
          await saveSessionDoc(userId, {
            cycleCount: nextCycle,
            targets: resetTargets,
            processedTargets: 0,
            totalTargets: resetTargets.length,
            progressPercent: 5,
            activePhase: `Starting Continuous Cycle #${nextCycle}...`,
          });
          await sleep(2500);
          continue;
        } else {
          await saveSessionDoc(userId, {
            status: 'COMPLETED',
            currentTargetName: null,
            activePhase: 'Crawl Completed',
            progressPercent: 100,
            pausedElapsedSeconds: computeElapsedSeconds(session),
            startedAtMs: null,
          });
          break;
        }
      }

      const target = targets[nextTargetIdx];
      targets[nextTargetIdx] = { ...target, status: 'crawling' };

      await saveSessionDoc(userId, {
        targets,
        currentTargetName: target.domain,
        activePhase: `Scanning ${target.domain} (Cycle #${session.cycleCount || 1})`,
        progressPercent: Math.max(5, session.progressPercent || 5),
      });

      const isTldTarget =
        target.type === 'tld_zone' || target.domain.startsWith('.') || target.domain.startsWith('*.');

      try {
        if (isTldTarget) {
          const tldClean = target.domain.replace(/^\*?\./, '').toLowerCase().trim();
          const tldResult = await discoverTldRootDomains(tldClean, {
            cycle: session.cycleCount || 1,
            maxPerPass: 60,
          });
          const discoveredList = tldResult.allDomains || [];
          await saveSessionDoc(userId, {
            zoneTotalRootDomains: discoveredList.length,
            zoneScannedDomains: 0,
            activePhase: `TLD Zone .${tldClean}: Crawling ${discoveredList.length} domains`,
          });

          for (let i = 0; i < discoveredList.length; i++) {
            const latest = await getSessionDoc(userId);
            if (latest.status !== 'RUNNING') break;

            const dom = discoveredList[i];
            await crawlDomain(dom, {
              userId,
              cycle: latest.cycleCount || 1,
              maxPages: 5,
              maxDepth: 1,
              delayMs: 250,
              tldZone: `.${tldClean}`,
              isExplicitTarget: false,
              skipSubdomainRecon: true,
            });

            const pct = Math.min(98, Math.max(5, Math.round(((i + 1) / Math.max(1, discoveredList.length)) * 100)));
            await saveSessionDoc(userId, {
              zoneScannedDomains: i + 1,
              progressPercent: pct,
              activePhase: `TLD .${tldClean} [${i + 1}/${discoveredList.length}]: ${dom}`,
            });
          }
        } else {
          const cleanDom = target.domain.replace(/^https?:\/\//i, '').split('/')[0].trim().toLowerCase();
          const result = await crawlDomain(cleanDom, {
            userId,
            cycle: session.cycleCount || 1,
            maxPages: 15,
            maxDepth: 2,
            delayMs: 250,
            isExplicitTarget: true,
            skipSubdomainRecon: false,
            onProgress: (pages, subdomains, emails) => {
              void saveSessionDoc(userId, {
                activeTargetResult: {
                  subdomains,
                  emails,
                  phones: 0,
                  pages,
                },
                activePhase: `Crawling ${cleanDom} • ${subdomains.toLocaleString()} subdomains • ${pages} pages`,
                progressPercent: Math.min(95, Math.max(15, 15 + pages * 5)),
              });
            },
          });

          await saveSessionDoc(userId, {
            activeTargetResult: {
              subdomains: result.subdomainCount || 0,
              emails: result.emailCount || 0,
              phones: result.phones?.length || 0,
              pages: result.pagesCrawled || 0,
            },
          });
        }
      } catch (err) {
        console.error(`[BackgroundRunner] Target crawl error (${target.domain}):`, err);
      }

      // Mark target completed if still running
      const postSession = await getSessionDoc(userId);
      if (postSession.status === 'RUNNING') {
        const updatedTargets = (postSession.targets || []).map((t) =>
          t.id === target.id ? { ...t, status: 'completed' as const } : t
        );
        const doneCount = updatedTargets.filter((t) => t.status === 'completed').length;
        const pct = Math.min(99, Math.round((doneCount / Math.max(1, updatedTargets.length)) * 100));
        await saveSessionDoc(userId, {
          targets: updatedTargets,
          processedTargets: doneCount,
          totalTargets: updatedTargets.length,
          progressPercent: pct,
        });
      }

      await sleep(1500);
    }
  } finally {
    activeLoops.delete(userId);
  }
}

export async function startDaemon(
  userId: string,
  targets: DaemonTargetItem[],
  isContinuous: boolean = true
): Promise<CrawlerSessionDoc> {
  const cleanTargets: DaemonTargetItem[] = (targets || []).map((t) => ({
    id: t.id,
    domain: t.domain,
    type: t.type,
    status: 'pending',
  }));

  const session = await saveSessionDoc(userId, {
    status: 'RUNNING',
    targets: cleanTargets,
    cycleCount: 1,
    processedTargets: 0,
    totalTargets: cleanTargets.length,
    currentTargetName: cleanTargets[0]?.domain || null,
    activePhase: cleanTargets[0] ? `Initializing ${cleanTargets[0].domain}...` : 'Standby',
    progressPercent: cleanTargets.length > 0 ? 5 : 0,
    startedAtMs: Date.now(),
    pausedElapsedSeconds: 0,
    isContinuous,
    activeTargetResult: null,
  });

  if (cleanTargets.length > 0) {
    void runDaemonLoop(userId);
  }
  return session;
}

export async function enqueueDaemonTargets(
  userId: string,
  newTargets: DaemonTargetItem[]
): Promise<CrawlerSessionDoc> {
  const current = await getSessionDoc(userId);
  const existingDomains = new Set((current.targets || []).map((t) => t.domain.toLowerCase()));
  const toAdd = (newTargets || [])
    .filter((t) => t.domain && !existingDomains.has(t.domain.toLowerCase()))
    .map((t) => ({ id: t.id, domain: t.domain, type: t.type, status: 'pending' as const }));

  const merged = [...(current.targets || []), ...toAdd];
  const updated = await saveSessionDoc(userId, {
    targets: merged,
    totalTargets: merged.length,
  });

  if (updated.status === 'RUNNING' && !activeLoops.get(userId)) {
    void runDaemonLoop(userId);
  }
  return updated;
}

export async function pauseDaemon(userId: string): Promise<CrawlerSessionDoc> {
  const current = await getSessionDoc(userId);
  const elapsed = computeElapsedSeconds(current);
  return saveSessionDoc(userId, {
    status: 'PAUSED',
    pausedElapsedSeconds: elapsed,
    startedAtMs: null,
    activePhase: 'Crawler Paused by Operator',
  });
}

export async function resumeDaemon(userId: string): Promise<CrawlerSessionDoc> {
  const updated = await saveSessionDoc(userId, {
    status: 'RUNNING',
    startedAtMs: Date.now(),
    activePhase: 'Resuming Background Crawler...',
  });
  void runDaemonLoop(userId);
  return updated;
}

export async function stopDaemon(userId: string): Promise<CrawlerSessionDoc> {
  const current = await getSessionDoc(userId);
  const elapsed = computeElapsedSeconds(current);
  return saveSessionDoc(userId, {
    status: 'COMPLETED',
    pausedElapsedSeconds: elapsed,
    startedAtMs: null,
    currentTargetName: null,
    activePhase: 'Crawl Completed',
    progressPercent: 100,
  });
}

export async function setDaemonContinuous(userId: string, isContinuous: boolean): Promise<CrawlerSessionDoc> {
  return saveSessionDoc(userId, { isContinuous });
}

export async function clearDaemonSession(userId: string): Promise<void> {
  try {
    const conn = await connectMongo();
    if (conn?.connection?.db) {
      await conn.connection.db.collection(COLLECTION_NAME).deleteOne({ userId });
    }
  } catch {}
}

export async function getDaemonStatus(userId: string): Promise<CrawlerSessionDoc & { elapsedSeconds: number; isLoopActive: boolean }> {
  await ensureBootResume();
  const session = await getSessionDoc(userId);
  if (session.status === 'RUNNING' && !activeLoops.get(userId) && session.targets.length > 0) {
    void runDaemonLoop(userId);
  }
  return {
    ...session,
    elapsedSeconds: computeElapsedSeconds(session),
    isLoopActive: Boolean(activeLoops.get(userId)),
  };
}
