import type { Finding, FindingCategory, RuleSettings, ScanState } from '../types/finding';
import { categories, severities } from '../types/finding';
import { calculateHealth } from '../core/health';
import { redactUrl } from '../utils/redact';
import { categoryKo, confidenceKo, localizeFinding, ruleLabelKo, severityKo } from '../ui/korean';
import type { HealthResult } from '../core/health';

type ReportOptions = Pick<RuleSettings, 'baselineFingerprints' | 'suppressedRuleIds'>;

interface BaselineDelta {
  newFindings: Finding[];
  existingFindings: Finding[];
  resolvedFingerprints: string[];
}

function reportFindings(state: ScanState, options?: ReportOptions): Finding[] {
  const suppressed = new Set(options?.suppressedRuleIds ?? []);
  return state.findings.filter((finding) => !suppressed.has(finding.ruleId));
}

function summary(findings: Finding[]): Record<string, number> {
  return Object.fromEntries(
    ['Critical', 'High', 'Medium', 'Low', 'Info'].map((severity) => [
      severity,
      findings.filter((finding) => finding.severity === severity).length,
    ]),
  );
}

function categorySummary(findings: Finding[]): Partial<Record<FindingCategory, number>> {
  return Object.fromEntries(
    categories.map((category) => [
      category,
      findings.filter((finding) => finding.category === category).length,
    ]),
  );
}

function baselineDelta(findings: Finding[], options?: ReportOptions): BaselineDelta {
  const baseline = new Set(options?.baselineFingerprints ?? []);
  const current = new Set(findings.map((finding) => finding.fingerprint));
  return {
    newFindings: findings.filter((finding) => !baseline.has(finding.fingerprint)),
    existingFindings: findings.filter((finding) => baseline.has(finding.fingerprint)),
    resolvedFingerprints: [...baseline].filter((fingerprint) => !current.has(fingerprint)),
  };
}

/** 기준선 대비 상태를 O(1)로 판단하기 위한 색인입니다. */
function existingFingerprints(delta: BaselineDelta): Set<string> {
  return new Set(delta.existingFindings.map((finding) => finding.fingerprint));
}

/** 점수가 왜 그렇게 나왔는지 보고서에서도 바로 알 수 있도록 감점 원인을 한 줄씩 정리합니다. */
function scoreCauses(
  health: HealthResult,
): Array<{ label: string; count: number; deduction: number }> {
  return health.topFactors.map((factor) => ({
    label: ruleLabelKo(factor.ruleId, factor.category),
    count: factor.count,
    deduction: factor.deduction,
  }));
}

function priorityFindings(findings: Finding[]): Finding[] {
  return [...findings]
    .sort((left, right) => severities.indexOf(left.severity) - severities.indexOf(right.severity))
    .filter((finding) => finding.severity !== 'Info')
    .slice(0, 5);
}

function cleanFinding(finding: Finding): Finding {
  const localized = localizeFinding(finding);
  return {
    ...localized,
    url: redactUrl(localized.url),
    evidence: { ...localized.evidence, snippet: localized.evidence.snippet?.slice(0, 1000) },
  };
}

export function reportJson(state: ScanState, options?: ReportOptions): string {
  const findings = reportFindings(state, options);
  const health = calculateHealth(state, findings);
  const delta = baselineDelta(findings, options);
  return JSON.stringify(
    {
      tool: 'SearchDev',
      target: redactUrl(state.targetUrl),
      scanDate: new Date(state.metrics.startedAt ?? Date.now()).toISOString(),
      scanMode: '읽기 전용',
      durationMs:
        state.metrics.completedAt && state.metrics.startedAt
          ? state.metrics.completedAt - state.metrics.startedAt
          : null,
      pagesScanned: state.metrics.pagesScanned,
      health,
      summary: summary(findings),
      categorySummary: categorySummary(findings),
      baseline: {
        new: delta.newFindings.length,
        existing: delta.existingFindings.length,
        resolved: delta.resolvedFingerprints.length,
      },
      findings: findings.map(cleanFinding),
    },
    null,
    2,
  );
}

export function reportMarkdown(state: ScanState, options?: ReportOptions): string {
  const findings = reportFindings(state, options);
  const counts = summary(findings);
  const byCategory = categorySummary(findings);
  const health = calculateHealth(state, findings);
  const delta = baselineDelta(findings, options);
  const priorities = priorityFindings(findings);
  const existing = existingFingerprints(delta);
  return `# SearchDev 검사 보고서\n\n## 한눈에 보기\n\n- 사이트 건강 점수: **${health.score ?? '검사 중'}${health.score === null ? '' : ` / 100 (${health.label})`}**\n- 중요 문제: **${findings.filter((finding) => finding.severity === 'Critical' || finding.severity === 'High').length}건**\n- 검사 주소: ${redactUrl(state.targetUrl)}\n- 검사 시각: ${new Date(state.metrics.startedAt ?? Date.now()).toISOString()}\n- 검사 방식: 읽기 전용 · 로컬 처리\n- 확인한 화면: ${state.metrics.pagesScanned}\n- 중요도별 개수: ${Object.entries(
    counts,
  )
    .map(([key, value]) => `${key} ${value}`)
    .join(
      ', ',
    )}\n- 분야별 개수: ${categories.map((category) => `${categoryKo[category]} ${byCategory[category] ?? 0}`).join(', ')}\n- 분야별 감점: ${
    Object.entries(health.deductionsByCategory)
      .map(([category, value]) => `${categoryKo[category as FindingCategory]} -${value}`)
      .join(', ') || '없음'
  }\n\n> 건강 점수는 조치 우선순위를 돕는 참고값이며 공식 보안 인증이나 절대 평가가 아닙니다.\n\n## 점수를 낮춘 주요 항목\n\n${
    scoreCauses(health)
      .map((cause) => `- ${cause.label} — ${cause.count}곳, -${cause.deduction}점`)
      .join('\n') || '감점 항목이 없습니다.'
  }\n\n## 기준선 비교\n\n- 새로운 문제: ${delta.newFindings.length}건\n- 해결된 문제: ${delta.resolvedFingerprints.length}건\n- 기존 문제: ${delta.existingFindings.length}건\n\n## 우선 조치 사항\n\n${
    priorities.length
      ? priorities
          .map((rawFinding, index) => {
            const finding = localizeFinding(rawFinding);
            return `${index + 1}. [${severityKo[rawFinding.severity]}] ${finding.title} — ${finding.recommendation}`;
          })
          .join('\n')
      : '우선 조치로 분류된 항목이 없습니다.'
  }\n\n## 전체 발견 사항\n\n${findings
    .map((rawFinding) => {
      const finding = localizeFinding(rawFinding);
      const baselineStatus = existing.has(finding.fingerprint) ? '기존 문제' : '새로운 문제';
      return `### [${severityKo[finding.severity]} / ${confidenceKo[finding.confidence]} / ${baselineStatus}] ${finding.title}\n\n**무엇이 문제인가요?** ${finding.description}\n\n**왜 확인해야 하나요?** ${finding.whyItMatters}\n\n**확인 근거:** ${finding.evidence.summary}\n\n**개발자에게 요청할 내용:** ${finding.recommendation}\n`;
    })
    .join('\n')}`;
}

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ??
      character,
  );
}

export function reportHtml(state: ScanState, options?: ReportOptions): string {
  const findings = reportFindings(state, options);
  const health = calculateHealth(state, findings);
  const delta = baselineDelta(findings, options);
  const priorities = priorityFindings(findings);
  const existing = existingFingerprints(delta);
  const counts = categorySummary(findings);
  const categoriesHtml = categories
    .map(
      (category) =>
        `<li><b>${counts[category] ?? 0}</b><span>${escapeHtml(categoryKo[category])}</span></li>`,
    )
    .join('');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>SearchDev 검사 보고서</title><style>body{font:14px system-ui;max-width:1000px;margin:40px auto;padding:0 20px;color:#172033;line-height:1.55}h1{margin-bottom:4px}.summary{display:grid;grid-template-columns:220px 1fr;gap:14px}.score,article,.box{border:1px solid #ccd3df;border-radius:8px;padding:16px;margin:12px 0}.score strong{display:block;font-size:52px;color:#245ab5}.categories{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;padding:0}.categories li{list-style:none;background:#f2f5f9;border-radius:6px;padding:9px}.categories b,.categories span{display:block}.tag{font-weight:700}.notice{background:#fff7db;border-left:4px solid #d0a11b;padding:10px}.delta{display:flex;gap:16px;flex-wrap:wrap}.muted{color:#5f6c7d}@media(max-width:650px){.summary{grid-template-columns:1fr}.categories{grid-template-columns:repeat(2,1fr)}}</style></head><body><h1>SearchDev 검사 보고서</h1><p class="muted">${escapeHtml(redactUrl(state.targetUrl))} · ${escapeHtml(new Date().toISOString())} · 읽기 전용 로컬 검사</p><section class="summary"><div class="score"><span>사이트 건강 점수</span><strong>${health.score ?? '—'}</strong><span>${escapeHtml(health.label)}</span></div><div class="box"><h2>한눈에 보기</h2><p><b>중요 문제 ${findings.filter((finding) => finding.severity === 'Critical' || finding.severity === 'High').length}건</b> · 전체 ${findings.length}건</p><ul class="categories">${categoriesHtml}</ul></div></section><p class="notice">이 점수는 조치 우선순위를 돕는 참고값이며 공식 보안 인증이나 절대 평가가 아닙니다.</p><section class="box"><h2>점수를 낮춘 주요 항목</h2>${
    scoreCauses(health).length
      ? `<ul>${scoreCauses(health)
          .map(
            (cause) =>
              `<li>${escapeHtml(cause.label)} — ${cause.count}곳, <b>-${cause.deduction}점</b></li>`,
          )
          .join(
            '',
          )}</ul><p class="muted">같은 문제가 여러 번 나와도 감점은 완만하게 늘어나며, 안내 수준 항목은 감점하지 않습니다.</p>`
      : '<p>감점 항목이 없습니다.</p>'
  }</section><section class="box"><h2>기준선 비교</h2><div class="delta"><b>새로운 문제 ${delta.newFindings.length}</b><b>해결된 문제 ${delta.resolvedFingerprints.length}</b><b>기존 문제 ${delta.existingFindings.length}</b></div></section><section class="box"><h2>우선 조치 사항</h2>${
    priorities.length
      ? `<ol>${priorities
          .map((rawFinding) => {
            const finding = localizeFinding(rawFinding);
            return `<li><b>${escapeHtml(finding.title)}</b> — ${escapeHtml(finding.recommendation)}</li>`;
          })
          .join('')}</ol>`
      : '<p>우선 조치로 분류된 항목이 없습니다.</p>'
  }</section><h2>전체 발견 사항</h2>${findings
    .map((rawFinding) => {
      const finding = localizeFinding(rawFinding);
      const baselineStatus = existing.has(finding.fingerprint) ? '기존 문제' : '새로운 문제';
      return `<article><h2>${escapeHtml(finding.title)}</h2><p class="tag">${escapeHtml(severityKo[finding.severity])} · ${escapeHtml(confidenceKo[finding.confidence])} · ${baselineStatus}</p><h3>무엇이 문제인가요?</h3><p>${escapeHtml(finding.description)}</p><h3>왜 확인해야 하나요?</h3><p>${escapeHtml(finding.whyItMatters)}</p><h3>확인 근거</h3><p>${escapeHtml(finding.evidence.summary)}</p><h3>개발자에게 요청할 내용</h3><p>${escapeHtml(finding.recommendation)}</p></article>`;
    })
    .join('')}</body></html>`;
}

export function reportSarif(state: ScanState, options?: ReportOptions): string {
  const localizedFindings = reportFindings(state, options).map(localizeFinding);
  const rules = [
    ...new Map(localizedFindings.map((finding) => [finding.ruleId, finding])).values(),
  ];
  return JSON.stringify(
    {
      version: '2.1.0',
      $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
      runs: [
        {
          tool: {
            driver: {
              name: 'SearchDev',
              informationUri: 'https://github.com/kdh1123/SearchDev',
              rules: rules.map((finding) => ({
                id: finding.ruleId,
                shortDescription: { text: finding.title },
                fullDescription: { text: finding.description },
                help: { text: finding.recommendation },
              })),
            },
          },
          results: localizedFindings.map((finding) => ({
            ruleId: finding.ruleId,
            level:
              finding.severity === 'Critical' || finding.severity === 'High'
                ? 'error'
                : finding.severity === 'Medium' || finding.severity === 'Low'
                  ? 'warning'
                  : 'note',
            message: { text: `${finding.title}: ${finding.evidence.summary}` },
            locations: [
              {
                physicalLocation: {
                  artifactLocation: { uri: redactUrl(finding.sourceFile ?? finding.url) },
                  region: finding.line
                    ? { startLine: finding.line, startColumn: finding.column ?? 1 }
                    : undefined,
                },
              },
            ],
            partialFingerprints: { searchDevFingerprint: finding.fingerprint },
          })),
        },
      ],
    },
    null,
    2,
  );
}

export function downloadReport(
  state: ScanState,
  format: 'json' | 'md' | 'html' | 'sarif',
  options?: ReportOptions,
): void {
  const content =
    format === 'json'
      ? reportJson(state, options)
      : format === 'md'
        ? reportMarkdown(state, options)
        : format === 'html'
          ? reportHtml(state, options)
          : reportSarif(state, options);
  const blob = new Blob([content], {
    type: format === 'html' ? 'text/html' : format === 'md' ? 'text/markdown' : 'application/json',
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `searchdev-report.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
