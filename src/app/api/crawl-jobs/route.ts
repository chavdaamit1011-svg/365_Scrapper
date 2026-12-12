import { NextRequest, NextResponse } from 'next/server';
import { redisQueue } from '@/lib/redisQueue';
import { crawlDomain } from '@/lib/crawler/crawlerEngine';
import { getAuthUser } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/**
 * POST /api/crawl-jobs
 * Enqueues a domain crawl job into Redis and executes native TS crawler asynchronously
 */
export async function POST(req: NextRequest) {
  try {
    const authUser = await getAuthUser(req);
    if (!authUser) {
      return NextResponse.json(
        { success: false, message: 'Authentication required.' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const domain = body.domain || body.target || body.url;

    if (!domain || typeof domain !== 'string' || !domain.trim()) {
      return NextResponse.json(
        { success: false, message: 'Please provide a valid domain to crawl.' },
        { status: 400 }
      );
    }

    const cleanDomain = domain.replace(/^https?:\/\//i, '').split('/')[0].trim().toLowerCase();
    const cycle = Number(body.cycle) || 1;
    const maxPages = Number(body.max_pages || body.maxPages) || 15;
    const maxDepth = Number(body.max_depth || body.maxDepth) || 2;
    const requestsPerSecond = Number(body.requests_per_second || body.requestsPerSecond) || 1;
    const respectRobotsTxt = body.respect_robots_txt !== undefined ? Boolean(body.respect_robots_txt) : true;
    const tldZone = typeof body.tld_zone === 'string' && body.tld_zone.trim() ? body.tld_zone.trim() : (typeof body.tldZone === 'string' && body.tldZone.trim() ? body.tldZone.trim() : undefined);
    const isExplicitTarget = body.is_explicit !== undefined ? Boolean(body.is_explicit) : !tldZone;
    const skipSubdomainRecon = body.skip_subdomains !== undefined ? Boolean(body.skip_subdomains) : (!isExplicitTarget && Boolean(tldZone));

    // 1. Reset control state to RUNNING and enqueue job into Redis (scoped to user)
    await redisQueue.setControlState('RUNNING', authUser.id);
    const job = await redisQueue.enqueueCrawlJob({
      userId: authUser.id,
      domain: cleanDomain,
      maxPages,
      maxDepth,
      requestsPerSecond,
      respectRobotsTxt,
    });

    console.log(`[API /api/crawl-jobs] Enqueued ${job.id} for ${cleanDomain} (user: ${authUser.id}). Starting asynchronous TS crawler...`);

    // 2. Trigger asynchronous background crawl execution (Non-blocking)
    (async () => {
      try {
        await redisQueue.updateJobStatus(job.id, 'running');

        const result = await crawlDomain(cleanDomain, {
          userId: authUser.id,
          cycle,
          maxPages,
          maxDepth,
          delayMs: Math.max(100, Math.floor(1000 / requestsPerSecond)),
          tldZone,
          isExplicitTarget,
          skipSubdomainRecon,
          onProgress: (pages, subdomains, emails) => {
            redisQueue.updateJobStatus(job.id, 'running', {
              pagesCrawled: pages,
              subdomainsCount: subdomains,
              emailsCount: emails,
            });
          },
        });

        await redisQueue.updateJobStatus(job.id, 'completed', {
          pagesCrawled: result.pagesCrawled,
          subdomainsCount: result.subdomainCount,
          emailsCount: result.emailCount,
        });

        console.log(`[API /api/crawl-jobs] Completed job ${job.id} for ${cleanDomain}`);
      } catch (err: any) {
        console.error(`[API /api/crawl-jobs] Job ${job.id} failed:`, err);
        await redisQueue.updateJobStatus(job.id, 'failed', {
          error: err?.message || 'Crawl failed',
        });
      }
    })();

    const redisStatus = redisQueue.getRedisStatus();

    // 3. Respond immediately with job_id and status
    return NextResponse.json({
      success: true,
      job_id: job.id,
      status: 'queued',
      domain: cleanDomain,
      redis_connected: redisStatus.connected,
      redis_url: redisStatus.url,
      created_at: job.createdAt,
    });
  } catch (err: any) {
    console.error('[API /api/crawl-jobs] Error enqueuing crawl job:', err);
    return NextResponse.json(
      { success: false, message: err.message || 'Failed to enqueue crawl job' },
      { status: 500 }
    );
  }
}

/**
 * GET /api/crawl-jobs
 * Lists all jobs and current Redis queue status for the authenticated user
 */
export async function GET(req: NextRequest) {
  try {
    const authUser = await getAuthUser(req);
    if (!authUser) {
      return NextResponse.json(
        { success: false, message: 'Authentication required.' },
        { status: 401 }
      );
    }

    const jobs = await redisQueue.getAllJobs(authUser.id);
    const controlState = await redisQueue.getControlState(authUser.id);
    const redisStatus = redisQueue.getRedisStatus();

    return NextResponse.json({
      success: true,
      control_state: controlState,
      redis_status: redisStatus,
      total_jobs: jobs.length,
      jobs,
    });
  } catch (err: any) {
    console.error('[API /api/crawl-jobs GET] Error fetching jobs:', err);
    return NextResponse.json(
      { success: false, message: 'Failed to retrieve jobs list' },
      { status: 500 }
    );
  }
}
