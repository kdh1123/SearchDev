import { analyzeDom } from '../analyzers/dom';
import { defaultRuleSettings } from '../core/settings';
import type { Finding, RuleSettings } from '../types/finding';
import { isDangerousNavigation, normalizeUrl, sameOrigin } from '../utils/url';
import { redactUrl } from '../utils/redact';

export interface CrawlResult {
  findings: Finding[];
  pagesScanned: number;
  errors: string[];
}

export interface CrawlPreview {
  included: string[];
  excluded: Array<{ url: string; reason: string }>;
}

export function previewSameOriginLinks(
  document: Document,
  startUrl: string,
  maxUrls = 30,
): CrawlPreview {
  const origin = new URL(startUrl).origin;
  const included = new Set<string>([redactUrl(normalizeUrl(startUrl) ?? startUrl)]);
  const excluded = new Map<string, string>();
  for (const anchor of document.querySelectorAll('a[href]')) {
    const raw = anchor.getAttribute('href') ?? '';
    const context = `${anchor.textContent ?? ''} ${anchor.getAttribute('aria-label') ?? ''} ${anchor.getAttribute('rel') ?? ''}`;
    const normalized = normalizeUrl(raw, startUrl);
    const displayUrl = redactUrl(normalized ?? raw).slice(0, 2_000);
    if (!normalized) excluded.set(displayUrl || '(빈 주소)', '웹페이지 주소가 아님');
    else if (!sameOrigin(normalized, origin)) excluded.set(displayUrl, '현재 사이트 범위 밖');
    else if (isDangerousNavigation(normalized, context))
      excluded.set(displayUrl, '삭제·결제 등 상태 변경 가능성');
    else if (included.size < maxUrls) included.add(redactUrl(normalized));
  }
  return {
    included: [...included].slice(0, maxUrls),
    excluded: [...excluded].slice(0, 100).map(([url, reason]) => ({ url, reason })),
  };
}

export async function crawlSameOrigin(
  startUrl: string,
  options: {
    maxPages: number;
    maxDepth: number;
    signal: AbortSignal;
    delayMs?: number;
    settings?: RuleSettings;
    /** 결과 메시지가 지나치게 커지지 않도록 누적 발견 항목을 제한합니다. */
    maxFindings?: number;
  },
): Promise<CrawlResult> {
  const origin = new URL(startUrl).origin;
  const settings = options.settings ?? defaultRuleSettings;
  const maxFindings = options.maxFindings ?? 3_000;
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
        redirect: 'manual',
        signal: options.signal,
        headers: { Accept: 'text/html,application/xhtml+xml' },
      });
      if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
        errors.push(
          `다른 주소로 이동하는 링크라 탐색하지 않았습니다: ${redactUrl(next.url)}. 이동 후 주소를 직접 열어 검사하세요.`,
        );
        continue;
      }
      if (!response.ok) {
        errors.push(
          `페이지를 열 수 없어 건너뛰었습니다 (HTTP ${response.status}): ${redactUrl(next.url)}`,
        );
        continue;
      }
      if (!response.headers.get('content-type')?.includes('text/html')) continue;
      const length = Number(response.headers.get('content-length') ?? '0');
      if (length > 2_000_000) {
        errors.push(`용량이 커서 건너뛴 페이지입니다: ${redactUrl(next.url)}`);
        continue;
      }
      const document = new DOMParser().parseFromString(
        (await response.text()).slice(0, 2_000_000),
        'text/html',
      );
      if (findings.length < maxFindings)
        findings.push(...analyzeDom(document, response.url || next.url, settings));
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
          `페이지를 확인하지 못했습니다 (${redactUrl(next.url)}): ${error instanceof Error ? error.message : '알 수 없는 오류'}`,
        );
    }
    if (options.delayMs !== 0)
      await new Promise((resolve) => setTimeout(resolve, options.delayMs ?? 500));
  }
  return { findings, pagesScanned: seen.size, errors };
}
