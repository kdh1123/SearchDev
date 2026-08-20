import { createFinding } from '../core/findings';
import type { Finding } from '../types/finding';

const recommendations: Record<string, string> = {
  'content-security-policy':
    'Define a restrictive CSP using nonces or hashes; avoid unsafe-inline and broad wildcards.',
  'strict-transport-security':
    'After confirming HTTPS-only operation, enable HSTS with an appropriate max-age.',
  'x-content-type-options': 'Set X-Content-Type-Options: nosniff.',
  'referrer-policy': 'Set an explicit policy such as strict-origin-when-cross-origin.',
  'permissions-policy': 'Disable browser capabilities that the application does not need.',
};

export function analyzeDocumentHeaders(headers: Record<string, string>, url: string): Finding[] {
  const lower = Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
  );
  const findings: Finding[] = [];
  const isHttps = new URL(url).protocol === 'https:';
  const required = [
    'content-security-policy',
    'x-content-type-options',
    'referrer-policy',
    'permissions-policy',
  ];
  if (isHttps) required.push('strict-transport-security');
  for (const name of required) {
    if (lower[name]) continue;
    findings.push(
      createFinding({
        ruleId: `headers.missing.${name}`,
        title: `Security header not observed: ${name}`,
        description: `The main document response did not include ${name}.`,
        whyItMatters:
          'Defense-in-depth headers reduce the impact of several browser-side attack classes.',
        category: 'Security',
        severity:
          name === 'content-security-policy' || name === 'strict-transport-security'
            ? 'Medium'
            : 'Low',
        confidence: 'Likely',
        url,
        origin: new URL(url).origin,
        evidence: { summary: `${name} was absent from the observed document response` },
        recommendation: recommendations[name],
        references: ['https://owasp.org/www-project-secure-headers/'],
      }),
    );
  }
  const csp = lower['content-security-policy'];
  if (
    csp &&
    (/unsafe-eval/i.test(csp) ||
      /default-src\s+\*/i.test(csp) ||
      /script-src[^;]*unsafe-inline/i.test(csp))
  ) {
    findings.push(
      createFinding({
        ruleId: 'headers.weak-csp',
        title: 'Potentially permissive Content Security Policy',
        description:
          'The observed CSP contains a directive that weakens script or source restrictions.',
        whyItMatters: 'Permissive directives reduce CSP protection if an injection flaw exists.',
        category: 'Security',
        severity: 'Medium',
        confidence: 'Likely',
        url,
        origin: new URL(url).origin,
        evidence: {
          summary: 'CSP contains unsafe-eval, script unsafe-inline, or a broad default wildcard',
          snippet: csp.slice(0, 300),
        },
        recommendation: recommendations['content-security-policy'],
        references: ['https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP'],
      }),
    );
  }
  return findings;
}

export function analyzeCors(headers: Record<string, string>, url: string): Finding[] {
  const lower = Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
  );
  const allowOrigin = lower['access-control-allow-origin'];
  const credentials = lower['access-control-allow-credentials']?.toLowerCase() === 'true';
  if (!allowOrigin) return [];
  const unsafeWildcard = allowOrigin === '*' && credentials;
  const unsafeNullOrigin = allowOrigin === 'null';
  if (!unsafeWildcard && !unsafeNullOrigin) return [];
  return [
    createFinding({
      ruleId: 'headers.potential-cors',
      title: 'Potential CORS misconfiguration',
      description:
        'The observed CORS response uses a wildcard with credentials or explicitly trusts the null origin.',
      whyItMatters:
        'Incorrect origin reflection or cache variation can expose cross-origin response data, but exploitability was not tested.',
      category: 'Security',
      severity: credentials ? 'High' : 'Medium',
      confidence: 'Potential',
      url,
      origin: new URL(url).origin,
      evidence: {
        summary: `Access-Control-Allow-Origin: ${allowOrigin}; credentials: ${credentials}`,
      },
      recommendation:
        'Allow only trusted origins, validate exact origins, and send Vary: Origin for dynamic policies.',
      references: ['https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS'],
    }),
  ];
}
