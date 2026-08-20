import { analyzeDom } from '../analyzers/dom';
import type { Finding } from '../types/finding';
import { isDangerousNavigation, normalizeUrl, sameOrigin } from '../utils/url';
import { redactUrl } from '../utils/redact';

export interface CrawlResult {
  findings: Finding[];
  pagesScanned: number;
  errors: string[];
}

export async function crawlSameOrigin(
  startUrl: string,
  options: { maxPages: number; maxDepth: number; signal: AbortSignal; delayMs?: number },
): Promise<CrawlResult> {
  const origin = new URL(startUrl).origin;
  const maxPages = Math.min(100, Math.max(1, options.maxPages));
  const maxDepth = Math.min(5, Math.max(0, options.maxDepth));
  const queue: Array<{ url: string; depth: number }> = [
    { url: normalizeUrl(startUrl) ?? startUrl, depth: 0 },
  ];
  const seen = new Set<string>();
  const findings: Finding[] = [];
  const errors: string[] = [];
  while (queue.length && seen.size < maxPages && !options.signal.aborted) {
    const next = queue.shift();
    if (
      !next ||
      seen.has(next.url) ||
      !sameOrigin(next.url, origin) ||
      isDangerousNavigation(next.url)
    )
      continue;
    seen.add(next.url);
    try {
      const response = await fetch(next.url, {
        method: 'GET',
        credentials: 'same-origin',
        redirect: 'follow',
        signal: options.signal,
        headers: { Accept: 'text/html,application/xhtml+xml' },
      });
      if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) continue;
      const length = Number(response.headers.get('content-length') ?? '0');
      if (length > 2_000_000) {
        errors.push(`Skipped oversized HTML: ${redactUrl(next.url)}`);
        continue;
      }
      const document = new DOMParser().parseFromString(
        (await response.text()).slice(0, 2_000_000),
        'text/html',
      );
      findings.push(...analyzeDom(document, response.url || next.url));
      if (next.depth < maxDepth) {
        for (const anchor of document.querySelectorAll('a[href]')) {
          const raw = anchor.getAttribute('href') ?? '';
          const context = `${anchor.textContent ?? ''} ${anchor.getAttribute('aria-label') ?? ''} ${anchor.getAttribute('rel') ?? ''}`;
          const normalized = normalizeUrl(raw, response.url || next.url);
          if (
            normalized &&
            sameOrigin(normalized, origin) &&
            !isDangerousNavigation(normalized, context) &&
            !seen.has(normalized)
          )
            queue.push({ url: normalized, depth: next.depth + 1 });
        }
      }
    } catch (error) {
      if (!options.signal.aborted)
        errors.push(
          `Crawler could not inspect ${redactUrl(next.url)}: ${error instanceof Error ? error.message : 'unknown error'}`,
        );
    }
    if (options.delayMs !== 0)
      await new Promise((resolve) => setTimeout(resolve, options.delayMs ?? 500));
  }
  return { findings, pagesScanned: seen.size, errors };
}
