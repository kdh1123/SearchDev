import type { Finding, ScanState } from '../types/finding';
import { redactUrl } from '../utils/redact';

function summary(state: ScanState): Record<string, number> {
  return Object.fromEntries(
    ['Critical', 'High', 'Medium', 'Low', 'Info'].map((severity) => [
      severity,
      state.findings.filter((finding) => finding.severity === severity).length,
    ]),
  );
}

function cleanFinding(finding: Finding): Finding {
  return {
    ...finding,
    url: redactUrl(finding.url),
    evidence: { ...finding.evidence, snippet: finding.evidence.snippet?.slice(0, 1000) },
  };
}

export function reportJson(state: ScanState): string {
  return JSON.stringify(
    {
      tool: 'SearchDev',
      target: redactUrl(state.targetUrl),
      scanDate: new Date(state.metrics.startedAt ?? Date.now()).toISOString(),
      scanMode: 'Passive',
      durationMs:
        state.metrics.completedAt && state.metrics.startedAt
          ? state.metrics.completedAt - state.metrics.startedAt
          : null,
      pagesScanned: state.metrics.pagesScanned,
      summary: summary(state),
      findings: state.findings.map(cleanFinding),
    },
    null,
    2,
  );
}

export function reportMarkdown(state: ScanState): string {
  const counts = summary(state);
  return `# SearchDev report\n\n- Target: ${redactUrl(state.targetUrl)}\n- Scan date: ${new Date(state.metrics.startedAt ?? Date.now()).toISOString()}\n- Mode: Passive\n- Pages: ${state.metrics.pagesScanned}\n- Severity: ${Object.entries(
    counts,
  )
    .map(([key, value]) => `${key} ${value}`)
    .join(
      ', ',
    )}\n\n${state.findings.map((finding) => `## [${finding.severity} / ${finding.confidence}] ${finding.title}\n\n${finding.description}\n\n**Evidence:** ${finding.evidence.summary}\n\n**Recommendation:** ${finding.recommendation}\n`).join('\n')}`;
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ??
      character,
  );
}

export function reportHtml(state: ScanState): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>SearchDev report</title><style>body{font:14px system-ui;max-width:1000px;margin:40px auto;color:#172033}article{border:1px solid #ccd3df;border-radius:8px;padding:16px;margin:12px 0}.tag{font-weight:700}</style></head><body><h1>SearchDev report</h1><p>Target: ${escapeHtml(redactUrl(state.targetUrl))}</p><p>Generated locally: ${escapeHtml(new Date().toISOString())}</p>${state.findings.map((finding) => `<article><h2>${escapeHtml(finding.title)}</h2><p class="tag">${finding.severity} · ${finding.confidence}</p><p>${escapeHtml(finding.description)}</p><h3>Evidence</h3><p>${escapeHtml(finding.evidence.summary)}</p><h3>How to fix</h3><p>${escapeHtml(finding.recommendation)}</p></article>`).join('')}</body></html>`;
}

export function downloadReport(state: ScanState, format: 'json' | 'md' | 'html'): void {
  const content =
    format === 'json'
      ? reportJson(state)
      : format === 'md'
        ? reportMarkdown(state)
        : reportHtml(state);
  const blob = new Blob([content], {
    type:
      format === 'html' ? 'text/html' : format === 'json' ? 'application/json' : 'text/markdown',
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `searchdev-report.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
