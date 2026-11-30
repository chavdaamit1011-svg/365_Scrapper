/**
 * Findomain High-Speed Native Recon Runner
 * Executes Findomain binary (the-screpper/bin/findomain.exe)
 * Queries 50+ OSINT sources (Certificates, APIs, Archives) in seconds
 */

import { execFile } from 'child_process';
import path from 'path';
import fs from 'fs';
import { cleanSubdomainCandidate } from './subdomainRecon';

export async function runFindomain(domain: string, timeoutMs: number = 50000): Promise<string[]> {
  const cleanDomain = domain.trim().toLowerCase().replace(/^\*?\./, '').replace(/\.+$/, '');
  if (!cleanDomain) return [];

  // 1. Locate findomain binary
  const candidates = [
    path.join(process.cwd(), 'bin', process.platform === 'win32' ? 'findomain.exe' : 'findomain'),
    path.join(process.cwd(), 'the-screpper', 'bin', process.platform === 'win32' ? 'findomain.exe' : 'findomain'),
  ];

  let binaryPath = '';
  for (const c of candidates) {
    if (fs.existsSync(c)) {
      binaryPath = c;
      break;
    }
  }

  if (!binaryPath) {
    try {
      binaryPath = 'findomain';
    } catch {
      return [];
    }
  }

  const scratchDir = path.join(process.cwd(), 'scratch');
  try {
    if (!fs.existsSync(scratchDir)) {
      fs.mkdirSync(scratchDir, { recursive: true });
    }
  } catch {}

  const safeDomainName = cleanDomain.replace(/[^a-z0-9_-]/gi, '_');
  const tempOutputFile = path.join(scratchDir, `findomain_${safeDomainName}_${Date.now()}.txt`);
  const results = new Set<string>();

  return new Promise<string[]>((resolve) => {
    // Flags: -t <target> -u <output_file> -q (quiet mode) --source-timeout 12
    const args = ['-t', cleanDomain, '-u', tempOutputFile, '-q', '--source-timeout', '12'];

    console.log(`[FindomainRunner] Executing Findomain OSINT recon on: ${cleanDomain}`);

    try {
      execFile(
        binaryPath,
        args,
        {
          timeout: timeoutMs,
          maxBuffer: 50 * 1024 * 1024,
        },
        (error) => {
          if (error && error.killed) {
            console.warn(`[FindomainRunner] Findomain timed out after ${timeoutMs}ms for ${cleanDomain}`);
          }

          // Parse results from generated output file
          try {
            if (fs.existsSync(tempOutputFile)) {
              const fileContent = fs.readFileSync(tempOutputFile, 'utf-8');
              const lines = fileContent.split(/\r?\n/);
              for (const line of lines) {
                const cleaned = cleanSubdomainCandidate(line, cleanDomain);
                if (cleaned) {
                  results.add(cleaned);
                }
              }
              // Clean up temporary file
              try {
                fs.unlinkSync(tempOutputFile);
              } catch {}
            }
          } catch (readErr: any) {
            console.warn(`[FindomainRunner] Could not read output file: ${readErr?.message}`);
          }

          console.log(`[FindomainRunner] Findomain completed for ${cleanDomain}: Extracted ${results.size} subdomains.`);
          resolve(Array.from(results));
        }
      );
    } catch (err: any) {
      console.warn(`[FindomainRunner] Failed to spawn Findomain: ${err?.message}`);
      resolve([]);
    }
  });
}
