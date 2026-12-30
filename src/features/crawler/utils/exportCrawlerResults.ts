import { ScrapedDataRecord } from '../types/crawler.types';

/**
 * Extracts clean domain records for export.
 * If a TLD Zone (.com, .in) is passed, its discovered child domains are exported cleanly.
 * No extra summary tags, meta badges, or artificial prefixes are injected into the domain names.
 */
export function getCleanExportRecords(records: ScrapedDataRecord[]): ScrapedDataRecord[] {
  const result: ScrapedDataRecord[] = [];
  const seenDomains = new Set<string>();

  for (const r of records) {
    if (r.isTldZone && Array.isArray(r.childDomains) && r.childDomains.length > 0) {
      for (const child of r.childDomains) {
        const d = (child.domain || '').toLowerCase().trim();
        if (d && !seenDomains.has(d)) {
          seenDomains.add(d);
          result.push(child);
        }
      }
    } else {
      const d = (r.domain || '').toLowerCase().trim();
      if (d && !seenDomains.has(d)) {
        seenDomains.add(d);
        result.push(r);
      }
    }
  }

  return result;
}

function triggerFileDownload(content: string, mimeType: string, filename: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Extracts unique clean hostnames (root domains + subdomains) for TXT export,
 * optionally capped to `limit` items (e.g., 1000 or 2000 out of 20K).
 */
export function extractUniqueHostsForTxt(records: ScrapedDataRecord[], limit?: number): string[] {
  const exportList = getCleanExportRecords(records);
  const seen = new Set<string>();
  const hosts: string[] = [];

  for (const r of exportList) {
    const root = (r.domain || '').toLowerCase().trim();
    if (root && !seen.has(root)) {
      seen.add(root);
      hosts.push(root);
      if (limit && limit > 0 && hosts.length >= limit) return hosts;
    }

    if (Array.isArray(r.subdomains)) {
      for (const sub of r.subdomains) {
        const cleanSub = (sub || '').toLowerCase().trim();
        if (cleanSub && !seen.has(cleanSub)) {
          seen.add(cleanSub);
          hosts.push(cleanSub);
          if (limit && limit > 0 && hosts.length >= limit) return hosts;
        }
      }
    }
  }

  return hosts;
}

/**
 * Clean & Standard CSV Exporter with optional item limit.
 * If exporting a single domain with 20K subdomains and limit=1000, caps its subdomains to 1000.
 * If exporting multiple domains and limit=1000, caps total exported domain rows to 1000.
 */
export function exportCrawlerResultsToCSV(
  records: ScrapedDataRecord[],
  filenamePrefix = 'scraped_data',
  limit?: number
): void {
  if (!records || records.length === 0) {
    alert('No scraped records available to export.');
    return;
  }

  let exportList = getCleanExportRecords(records);
  const safeLimit = limit && limit > 0 ? Math.floor(limit) : undefined;
  if (safeLimit && exportList.length > safeLimit) {
    exportList = exportList.slice(0, safeLimit);
  }

  const headers = [
    'Domain',
    'Discovered Subdomains',
    'Subdomain Count',
    'Verified Emails',
    'Email Count',
    'Verified Phones',
    'Phone Count',
    'Category',
    'Country',
    'Country Code',
    'Pages Crawled',
    'Status',
    'Discovered At',
  ];

  const rows = exportList.map((r) => {
    const rawSubs = Array.isArray(r.subdomains) && r.subdomains.length > 0
      ? r.subdomains
      : (r.subdomain ? [r.subdomain] : []);
    const slicedSubs = safeLimit && exportList.length === 1 ? rawSubs.slice(0, safeLimit) : rawSubs;
    const subsStr = slicedSubs.join('; ');

    const emailsStr = Array.isArray(r.emails) && r.emails.length > 0
      ? r.emails.join('; ')
      : (r.email || '');
    const subCount = slicedSubs.length || r.subdomainCount || 0;
    const emCount = r.emailCount ?? (r.emails ? r.emails.length : (r.email ? 1 : 0));
    const phonesStr = Array.isArray(r.phones) && r.phones.length > 0
      ? r.phones.join('; ')
      : '';
    const phCount = Array.isArray(r.phones) ? r.phones.length : 0;
    const pagesCount = Array.isArray(r.crawledPages) && r.crawledPages.length > 0
      ? r.crawledPages.length
      : (r.pagesCrawled || 0);

    return [
      `"${(r.domain || '').replace(/"/g, '""')}"`,
      `"${subsStr.replace(/"/g, '""')}"`,
      `"${subCount}"`,
      `"${emailsStr.replace(/"/g, '""')}"`,
      `"${emCount}"`,
      `"${phonesStr.replace(/"/g, '""')}"`,
      `"${phCount}"`,
      `"${(r.category || 'Corporate & Business').replace(/"/g, '""')}"`,
      `"${(r.country || '').replace(/"/g, '""')}"`,
      `"${(r.countryCode || '').replace(/"/g, '""')}"`,
      `"${pagesCount}"`,
      `"${(r.status || 'RESOLVED').replace(/"/g, '""')}"`,
      `"${(r.discoveredAt || '').replace(/"/g, '""')}"`,
    ];
  });

  const csvContent = [headers.join(','), ...rows.map((row) => row.join(','))].join('\r\n');
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const limitTag = safeLimit ? `_top${safeLimit}` : '';
  triggerFileDownload(csvContent, 'text/csv;charset=utf-8;', `${filenamePrefix}${limitTag}_${timestamp}.csv`);
}

/**
 * Clean TXT Exporter (one domain/subdomain per line) with optional item limit.
 */
export function exportCrawlerResultsToTXT(
  records: ScrapedDataRecord[],
  filenamePrefix = 'scraped_domains',
  limit?: number
): void {
  if (!records || records.length === 0) {
    alert('No scraped records available to export.');
    return;
  }

  const safeLimit = limit && limit > 0 ? Math.floor(limit) : undefined;
  const hosts = extractUniqueHostsForTxt(records, safeLimit);

  if (hosts.length === 0) {
    alert('No domains or subdomains found to export.');
    return;
  }

  const txtContent = hosts.join('\n');
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const limitTag = safeLimit ? `_${hosts.length}` : `_${hosts.length}`;
  triggerFileDownload(txtContent, 'text/plain;charset=utf-8;', `${filenamePrefix}${limitTag}_${timestamp}.txt`);
}

function triggerBinaryDownload(bytes: Uint8Array, mimeType: string, filename: string): void {
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function sanitizePdfText(input: string): string {
  return String(input || '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

/**
 * Generates a valid multi-page PDF 1.4 document from text lines using standard Helvetica fonts.
 */
function buildPdfBytes(title: string, subtitle: string, bodyLines: string[]): Uint8Array {
  const pageWidth = 595; // A4 pt
  const pageHeight = 842;
  const marginX = 40;
  const startY = 790;
  const lineHeight = 13;
  const linesPerPage = 54;

  const pages: string[][] = [];
  for (let i = 0; i < bodyLines.length; i += linesPerPage) {
    pages.push(bodyLines.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) pages.push(['No records']);

  // PDF Object layout:
  // 1: Catalog, 2: Pages, 3: Helvetica, 4: Helvetica-Bold
  // For each page i: contentObjId = 5 + i*2, pageObjId = 6 + i*2
  const objects: string[] = [];
  const pageObjIds: number[] = [];

  for (let i = 0; i < pages.length; i++) {
    pageObjIds.push(6 + i * 2);
  }

  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`);
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
  objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const contentId = 5 + pIdx * 2;
    const pageId = 6 + pIdx * 2;
    const pageLines = pages[pIdx];

    const ops: string[] = [];
    ops.push('BT');
    ops.push(`/F2 13 Tf`);
    ops.push(`${marginX} ${startY} Td`);
    ops.push(`(${sanitizePdfText(title)}) Tj`);
    ops.push(`/F1 9 Tf`);
    ops.push(`0 -16 Td`);
    ops.push(`(${sanitizePdfText(`${subtitle} | Page ${pIdx + 1}/${pages.length}`)}) Tj`);
    ops.push(`0 -18 Td`);
    ops.push(`/F1 9.5 Tf`);

    for (const rawLine of pageLines) {
      const clipped = rawLine.length > 96 ? `${rawLine.slice(0, 93)}...` : rawLine;
      ops.push(`(${sanitizePdfText(clipped)}) Tj`);
      ops.push(`0 -${lineHeight} Td`);
    }
    ops.push('ET');

    const streamStr = ops.join('\n');
    const streamLen = new TextEncoder().encode(streamStr).length;
    objects.push(`${contentId} 0 obj\n<< /Length ${streamLen} >>\nstream\n${streamStr}\nendstream\nendobj\n`);
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );
  }

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let currentOffset = 0;

  const pushStr = (s: string) => {
    const b = encoder.encode(s);
    chunks.push(b);
    currentOffset += b.length;
  };

  pushStr('%PDF-1.4\n');
  for (const obj of objects) {
    offsets.push(currentOffset);
    pushStr(obj);
  }

  const xrefOffset = currentOffset;
  pushStr(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (let i = 1; i <= objects.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

/**
 * Clean PDF Exporter with optional item limit.
 */
export function exportCrawlerResultsToPDF(
  records: ScrapedDataRecord[],
  filenamePrefix = 'scraped_intelligence',
  limit?: number
): void {
  if (!records || records.length === 0) {
    alert('No scraped records available to export.');
    return;
  }

  const safeLimit = limit && limit > 0 ? Math.floor(limit) : undefined;
  const exportList = getCleanExportRecords(records);
  const hosts = extractUniqueHostsForTxt(exportList, safeLimit);

  const lines: string[] = [];
  for (const r of exportList.slice(0, safeLimit || exportList.length)) {
    const emailPart = r.emails?.length ? r.emails.slice(0, 3).join(', ') : (r.email || 'None');
    const phonePart = r.phones?.length ? r.phones.slice(0, 3).join(', ') : 'None';
    lines.push(`DOMAIN: ${r.domain} (${r.country || 'Global'}) | Subdomains: ${r.subdomainCount || r.subdomains?.length || 0}`);
    lines.push(`  Emails: ${emailPart} | Phones: ${phonePart}`);
  }
  lines.push('--------------------------------------------------------------------------------------------');
  lines.push(`HOSTNAMES LIST (${hosts.length.toLocaleString()} entries):`);
  hosts.forEach((h, idx) => {
    lines.push(`${idx + 1}. ${h}`);
  });

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const pdfBytes = buildPdfBytes(
    'The Scrapper - Domain & Subdomain Intelligence Report',
    `Exported ${hosts.length.toLocaleString()} hostnames (${new Date().toLocaleString()})`,
    lines
  );
  triggerBinaryDownload(pdfBytes, 'application/pdf', `${filenamePrefix}_${hosts.length}_${timestamp}.pdf`);
}

/**
 * Exports a single targeted domain or specific TLD scraping (.com, .in, example.com) cleanly in CSV, PDF, or TXT.
 */
export function exportSingleTarget(
  record: ScrapedDataRecord,
  format: 'csv' | 'txt' | 'pdf' = 'csv',
  limit?: number
): void {
  if (!record) return;

  const isTld = Boolean(record.isTldZone);
  const cleanName = isTld
    ? record.domain.replace(/^\./, '').replace(/[^a-zA-Z0-9_-]/g, '_')
    : record.domain.replace(/[^a-zA-Z0-9_-]/g, '_');
  const recordsToExport = isTld && record.childDomains && record.childDomains.length > 0 ? record.childDomains : [record];
  const prefix = `${cleanName}_scraped_data`;

  if (format === 'txt') {
    exportCrawlerResultsToTXT(recordsToExport, prefix, limit);
  } else if (format === 'pdf') {
    exportCrawlerResultsToPDF(recordsToExport, prefix, limit);
  } else {
    exportCrawlerResultsToCSV(recordsToExport, prefix, limit);
  }
}

export function exportSingleTargetToCSV(record: ScrapedDataRecord, limit?: number): void {
  exportSingleTarget(record, 'csv', limit);
}

export function exportSingleTargetToTXT(record: ScrapedDataRecord, limit?: number): void {
  exportSingleTarget(record, 'txt', limit);
}

export function exportSingleTargetToPDF(record: ScrapedDataRecord, limit?: number): void {
  exportSingleTarget(record, 'pdf', limit);
}
