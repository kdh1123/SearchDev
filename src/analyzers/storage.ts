import { createFinding } from '../core/findings';
import type { Finding } from '../types/finding';
import { looksSensitiveName, previewValue } from '../utils/redact';

export function analyzeStorage(
  storage: Storage,
  storageName: 'localStorage' | 'sessionStorage',
  url: string,
): Finding[] {
  const findings: Finding[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    if (!key || !looksSensitiveName(key)) continue;
    const value = storage.getItem(key) ?? '';
    findings.push(
      createFinding({
        ruleId: 'privacy.sensitive-storage',
        title: 'Potentially sensitive browser storage entry',
        description: `A ${storageName} key name suggests it may hold authentication or secret material.`,
        whyItMatters:
          'Web Storage is readable by JavaScript in the origin, including any successful XSS.',
        category: 'Privacy',
        severity: 'Medium',
        confidence: 'Potential',
        url,
        origin: new URL(url).origin,
        evidence: {
          summary: `${storageName} key "${key}" matched a sensitive-name heuristic`,
          metadata: { preview: previewValue(value), length: value.length },
        },
        recommendation:
          'Prefer HttpOnly, Secure cookies for session credentials and avoid long-lived secrets in Web Storage.',
        references: [
          'https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html',
        ],
      }),
    );
  }
  return findings;
}
