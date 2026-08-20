import type { Finding } from '../types/finding';
import { fingerprint } from '../utils/fingerprint';
import { redactUrl } from '../utils/redact';

export type FindingInput = Omit<
  Finding,
  'id' | 'fingerprint' | 'timestamp' | 'occurrences' | 'status'
>;

export function createFinding(input: FindingInput): Finding {
  const safeUrl = redactUrl(input.url);
  const safeSourceFile = input.sourceFile?.startsWith('http')
    ? redactUrl(input.sourceFile)
    : input.sourceFile;
  const key = fingerprint([
    input.ruleId,
    safeUrl,
    input.selector,
    safeSourceFile,
    input.line,
    input.evidence.summary,
  ]);
  return {
    ...input,
    url: safeUrl,
    sourceFile: safeSourceFile,
    id: `${input.ruleId}:${key}`,
    fingerprint: key,
    timestamp: Date.now(),
    occurrences: 1,
    status: 'open',
  };
}

export function mergeFindings(existing: Finding[], incoming: Finding[]): Finding[] {
  const merged = new Map(existing.map((finding) => [finding.fingerprint, finding]));
  for (const finding of incoming) {
    const previous = merged.get(finding.fingerprint);
    merged.set(
      finding.fingerprint,
      previous
        ? {
            ...previous,
            ...finding,
            id: previous.id,
            timestamp: previous.timestamp,
            occurrences: previous.occurrences + finding.occurrences,
          }
        : finding,
    );
  }
  return [...merged.values()];
}
