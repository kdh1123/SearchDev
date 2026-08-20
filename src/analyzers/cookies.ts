import { createFinding } from '../core/findings';
import type { Finding } from '../types/finding';
import { fingerprint } from '../utils/fingerprint';

type ObservableCookie = Pick<
  chrome.cookies.Cookie,
  'name' | 'secure' | 'httpOnly' | 'sameSite' | 'domain' | 'path' | 'expirationDate' | 'session'
>;

export function analyzeCookies(cookies: ObservableCookie[], url: string): Finding[] {
  const findings: Finding[] = [];
  for (const cookie of cookies) {
    const cookieRef = fingerprint([new URL(url).origin, cookie.name]);
    if (new URL(url).protocol === 'https:' && !cookie.secure)
      findings.push(
        createFinding({
          ruleId: 'cookies.missing-secure',
          title: 'Cookie lacks the Secure flag',
          description:
            'A cookie available to this HTTPS site is not restricted to secure transport.',
          whyItMatters: 'The cookie may be sent over HTTP if a matching insecure route is reached.',
          category: 'Security',
          severity: 'Medium',
          confidence: 'Confirmed',
          url,
          origin: new URL(url).origin,
          evidence: {
            summary: `Cookie ${cookieRef} has Secure=false`,
            metadata: { domain: cookie.domain, path: cookie.path, session: cookie.session },
          },
          recommendation: 'Set Secure on cookies that should only travel over HTTPS.',
          references: ['https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Set-Cookie'],
        }),
      );
    if (!cookie.httpOnly)
      findings.push(
        createFinding({
          ruleId: 'cookies.missing-httponly',
          title: 'Cookie is readable by JavaScript',
          description: 'A cookie available to this site does not use HttpOnly.',
          whyItMatters:
            'If the cookie contains a session credential, XSS could read it; the cookie purpose is unknown.',
          category: 'Security',
          severity: 'Low',
          confidence: 'Potential',
          url,
          origin: new URL(url).origin,
          evidence: {
            summary: `Cookie ${cookieRef} has HttpOnly=false; its name and value are not retained`,
            metadata: { domain: cookie.domain, path: cookie.path },
          },
          recommendation:
            'Apply HttpOnly to session/authentication cookies that JavaScript does not need.',
          references: ['https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Set-Cookie'],
        }),
      );
    if (cookie.sameSite === 'no_restriction')
      findings.push(
        createFinding({
          ruleId: 'cookies.samesite-none',
          title: 'Cookie allows cross-site contexts',
          description: 'A cookie uses SameSite=None.',
          whyItMatters:
            'This may be intentional for federation or embeds, but state-changing endpoints need strong CSRF defenses.',
          category: 'Security',
          severity: 'Low',
          confidence: 'Potential',
          url,
          origin: new URL(url).origin,
          evidence: { summary: `Cookie ${cookieRef} uses SameSite=None; its purpose is unknown` },
          recommendation:
            'Use Lax or Strict where compatible; otherwise verify Secure and independent CSRF protections.',
          references: [
            'https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Set-Cookie/SameSite',
          ],
        }),
      );
  }
  return findings;
}
