/**
 * ProjectDiscovery Subfinder Native Execution Runner
 * Directly executes standalone binary (the-screpper/bin/subfinder.exe or PATH)
 * Queries 30+ passive OSINT engines with zero Docker overhead
 */

import { execFile } from 'child_process';
import path from 'path';
import fs from 'fs';
import { cleanSubdomainCandidate } from './subdomainRecon';

export async function runSubfinder(domain: string, timeoutMs: number = 120000): Promise<string[]> {
  const cleanDomain = domain.trim().toLowerCase().replace(/^\*?\./, '').replace(/\.+$/, '');
  if (!cleanDomain) return [];

  // 1. Locate subfinder binary
  const candidates = [
    path.join(process.cwd(), 'bin', process.platform === 'win32' ? 'subfinder.exe' : 'subfinder'),
    path.join(process.cwd(), 'the-screpper', 'bin', process.platform === 'win32' ? 'subfinder.exe' : 'subfinder'),
  ];

  let binaryPath = '';
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      binaryPath = c;
      break;
    }
  }

  if (!binaryPath) {
    // Fallback: check if subfinder is installed globally in system PATH
    try {
      binaryPath = 'subfinder';
    } catch {
      return [];
    }
  }

  // Create isolated scratch dir for subfinder config & cache to bypass OS permission locks
  const scratchDir = path.join(process.cwd(), 'scratch');
  try {
    if (!fs.existsSync(scratchDir)) {
      fs.mkdirSync(scratchDir, { recursive: true });
    }
  } catch {}

  const results = new Set<string>();

  return new Promise<string[]>((resolve) => {
    // ProjectDiscovery Subfinder CLI flags:
    // -d <domain> : target domain
    // -all : use all 30+ passive sources
    // -silent : output only discovered subdomains
    // -duc : disable automatic update checks
    // -timeout 20 : timeout per source to prevent hanging on stalled endpoints
    // -t 45 : concurrent goroutines
    const args = ['-d', cleanDomain, '-all', '-silent', '-duc', '-timeout', '20', '-t', '45'];

    const childEnv = {
      ...process.env,
      APPDATA: scratchDir,
      LOCALAPPDATA: scratchDir,
      HOME: scratchDir,
      USERPROFILE: scratchDir,
    };

    console.log(`[SubfinderRunner] Executing native OSINT subfinder on: ${cleanDomain}`);

    try {
      execFile(
        binaryPath,
        args,
        {
          env: childEnv,
          timeout: timeoutMs,
          maxBuffer: 50 * 1024 * 1024, // 50MB maxBuffer for massive multi-thousand subdomain payloads
        },
        (error, stdout) => {
          if (error && error.killed) {
            console.warn(`[SubfinderRunner] Execution timed out after ${timeoutMs}ms for ${cleanDomain}`);
          } else if (error && !stdout) {
            console.warn(`[SubfinderRunner] Subfinder notice: ${error.message}`);
          }

          if (stdout) {
            const lines = stdout.split(/\r?\n/);
            for (const line of lines) {
              const cleaned = cleanSubdomainCandidate(line, cleanDomain);
              if (cleaned) {
                results.add(cleaned);
              }
            }
          }

          console.log(`[SubfinderRunner] Subfinder finished for ${cleanDomain}: Extracted ${results.size} subdomains.`);
          resolve(Array.from(results));
        }
      );
    } catch (err: any) {
      console.warn(`[SubfinderRunner] Failed to spawn subfinder: ${err?.message}`);
      resolve([]);
    }
  });
}
