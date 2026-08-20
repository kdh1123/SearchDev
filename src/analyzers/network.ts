import { createFinding } from '../core/findings';
import type { Finding, NetworkRecord } from '../types/finding';
import { analyzeCors, analyzeDocumentHeaders } from './headers';
import { defaultRuleSettings } from '../core/settings';
import type { RuleSettings } from '../types/finding';

function networkFinding(
  record: NetworkRecord,
  pageUrl: string,
  fields: Pick<
    Finding,
    | 'ruleId'
    | 'title'
    | 'description'
    | 'whyItMatters'
    | 'category'
    | 'severity'
    | 'confidence'
    | 'recommendation'
    | 'references'
  >,
  summary: string,
): Finding {
  return createFinding({
    ...fields,
    url: record.url,
    origin: new URL(pageUrl).origin,
    requestId: record.requestId,
    evidence: {
      summary,
      metadata: {
        method: record.method,
        status: record.status,
        durationMs: Math.round(record.duration),
        transferBytes: record.transferSize,
        mimeType: record.mimeType,
      },
    },
  });
}

export interface NetworkAnalysisContext {
  settings?: RuleSettings;
  /** 같은 방식·주소로 앞서 관찰된 요청 수. 중복 요청 판단에만 사용합니다. */
  previousRequests?: number;
}

export function analyzeNetworkRecord(
  record: NetworkRecord,
  pageUrl: string,
  context: NetworkAnalysisContext = {},
): Finding[] {
  const settings = context.settings ?? defaultRuleSettings;
  const previousRequests = context.previousRequests ?? 0;
  const findings: Finding[] = [];
  const refs = ['https://developer.mozilla.org/en-US/docs/Web/HTTP/Status'];
  if (record.status >= 400)
    findings.push(
      networkFinding(
        record,
        pageUrl,
        {
          ruleId: 'network.http-error',
          title: `HTTP ${record.status} response`,
          description: 'A request returned an HTTP error status.',
          whyItMatters:
            'Failed requests can break page behavior and may expose unhandled error paths.',
          category: 'Network',
          severity: record.status >= 500 ? 'High' : 'Medium',
          confidence: 'Confirmed',
          recommendation: 'Check the request URL, server logs, and client-side error handling.',
          references: refs,
        },
        `${record.method} returned ${record.status} ${record.statusText}`,
      ),
    );
  if (record.status >= 300 && record.status < 400)
    findings.push(
      networkFinding(
        record,
        pageUrl,
        {
          ruleId: 'network.redirect',
          title: 'HTTP redirect observed',
          description: 'The request returned a redirect response.',
          whyItMatters:
            'Redirects add latency; unvalidated redirect targets can also become a security issue, though this observation does not prove one.',
          category: 'Network',
          severity: 'Info',
          confidence: 'Confirmed',
          recommendation:
            'Remove unnecessary redirect hops and validate any user-influenced destination against an allowlist.',
          references: ['https://developer.mozilla.org/en-US/docs/Web/HTTP/Redirections'],
        },
        `HTTP ${record.status}; Location: ${record.responseHeaders.location ?? '(not exposed)'}`,
      ),
    );
  if (record.status === 0)
    findings.push(
      networkFinding(
        record,
        pageUrl,
        {
          ruleId: 'network.failed',
          title: 'Network request failed',
          description: 'No HTTP response status was observed.',
          whyItMatters:
            'The request may have been blocked, cancelled, or failed due to DNS, TLS, CORS, or connectivity.',
          category: 'Network',
          severity: 'Medium',
          confidence: 'Likely',
          recommendation: 'Inspect the browser Network details and server reachability.',
          references: refs,
        },
        `${record.method} completed without a response status`,
      ),
    );
  if (record.duration > settings.slowRequestMs)
    findings.push(
      networkFinding(
        record,
        pageUrl,
        {
          ruleId: 'network.slow',
          title: 'Slow network request',
          description: `The observed request exceeded the configured ${settings.slowRequestMs} ms threshold.`,
          whyItMatters: 'Slow critical requests delay interactivity and user-visible content.',
          category: 'Performance',
          severity: record.duration > settings.verySlowRequestMs ? 'Medium' : 'Low',
          confidence: 'Confirmed',
          recommendation:
            'Profile server time, connection setup, payload, and dependency ordering.',
          references: ['https://web.dev/articles/ttfb'],
        },
        `Request took ${Math.round(record.duration)} ms`,
      ),
    );
  const size = Math.max(record.transferSize, record.resourceSize);
  const threshold = record.mimeType.includes('javascript')
    ? settings.largeScriptBytes
    : record.mimeType.startsWith('image/')
      ? settings.largeImageBytes
      : settings.largeOtherBytes;
  if (size > threshold)
    findings.push(
      networkFinding(
        record,
        pageUrl,
        {
          ruleId: 'network.large-resource',
          title: 'Large resource',
          description: 'The resource exceeds the type-aware size threshold.',
          whyItMatters: 'Large transfers consume bandwidth and can delay rendering or execution.',
          category: 'Performance',
          severity: size > threshold * 3 ? 'Medium' : 'Low',
          confidence: 'Confirmed',
          recommendation: 'Compress, resize, split, lazy-load, or remove unused content.',
          references: ['https://web.dev/learn/performance/understanding-the-critical-path'],
        },
        `${size.toLocaleString()} bytes for ${record.mimeType || 'unknown type'}`,
      ),
    );
  if (pageUrl.startsWith('https:') && record.url.startsWith('http:'))
    findings.push(
      networkFinding(
        record,
        pageUrl,
        {
          ruleId: 'network.mixed-content',
          title: 'Mixed content request',
          description: 'An HTTPS document requested an HTTP resource.',
          whyItMatters: 'HTTP subresources can be blocked or altered in transit.',
          category: 'Security',
          severity: 'High',
          confidence: 'Confirmed',
          recommendation: 'Serve and reference the resource over HTTPS.',
          references: ['https://developer.mozilla.org/en-US/docs/Web/Security/Mixed_content'],
        },
        'HTTPS page requested an HTTP URL',
      ),
    );
  if (previousRequests >= 1 && !record.fromCache)
    findings.push(
      networkFinding(
        record,
        pageUrl,
        {
          ruleId: 'network.duplicate',
          title: 'Duplicate uncached request',
          description: 'The same method and URL were requested more than once.',
          whyItMatters: 'Duplicate transfers can waste bandwidth and duplicate backend work.',
          category: 'Performance',
          severity: 'Low',
          confidence: 'Likely',
          recommendation:
            'Deduplicate callers, share in-flight promises, or configure effective caching.',
          references: ['https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching'],
        },
        `${record.method} ${record.url} was already requested ${previousRequests} time(s) without a cache hit`,
      ),
    );
  if (record.mimeType === '' && record.status >= 200 && record.status < 400)
    findings.push(
      networkFinding(
        record,
        pageUrl,
        {
          ruleId: 'network.missing-content-type',
          title: 'Response content type not observed',
          description: 'A successful response did not expose a MIME type.',
          whyItMatters:
            'Missing content types can cause incorrect handling and weaken nosniff protections.',
          category: 'Network',
          severity: 'Low',
          confidence: 'Likely',
          recommendation: 'Return a correct Content-Type and X-Content-Type-Options: nosniff.',
          references: ['https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Type'],
        },
        'Successful response has no observed MIME type',
      ),
    );
  findings.push(...analyzeCors(record.responseHeaders, record.url));
  if (record.mimeType.includes('text/html') && record.url.split('#')[0] === pageUrl.split('#')[0])
    findings.push(...analyzeDocumentHeaders(record.responseHeaders, record.url));
  return findings;
}
