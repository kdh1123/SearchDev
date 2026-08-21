import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ruleLabelKo, categoryKo, severityKo, confidenceKo, phaseKo } from '../src/ui/korean';
import { ruleFamily } from '../src/core/health';
import { categories, confidences, findingStatuses, severities } from '../src/types/finding';
import { statusKo, statusHelp } from '../src/ui/findingText';
import { vitalDefinitions, vitalOrder } from '../src/core/vitals';

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    return statSync(path).isDirectory() ? sourceFiles(path) : /\.tsx?$/.test(entry) ? [path] : [];
  });
}

/** 분석기가 실제로 내보내는 규칙 식별자를 소스에서 직접 읽어 옵니다. */
function declaredRuleIds(): string[] {
  const ids = new Set<string>();
  for (const file of sourceFiles('src')) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/ruleId:\s*'([a-z0-9.-]+)'/g)) ids.add(match[1]);
    // headers.missing.* 처럼 이름을 조합해 만드는 규칙도 포함합니다.
    for (const match of source.matchAll(/ruleId:\s*`([a-z0-9.-]+)\.\$\{/g))
      ids.add(`${match[1]}.generated`);
  }
  return [...ids].sort();
}

describe('Korean copy coverage', () => {
  const ruleIds = declaredRuleIds();

  it('finds the rule identifiers the analyzers actually emit', () => {
    expect(ruleIds.length).toBeGreaterThan(30);
    expect(ruleIds).toContain('a11y.image-alt');
    expect(ruleIds).toContain('network.mixed-content');
  });

  /**
   * 새 규칙을 추가하면서 한국어 이름을 빠뜨리면 이 테스트가 실패합니다.
   * 라벨이 없으면 화면에 "보안 항목"처럼 분야 이름만 나와 무엇이 문제인지 알 수 없게 됩니다.
   */
  it('has a Korean label for every rule family', () => {
    const missing = ruleIds.filter((ruleId) => {
      const family = ruleFamily(ruleId);
      const label = ruleLabelKo(family, 'Security');
      return label === '보안 항목';
    });
    expect(missing, `한국어 라벨이 없는 규칙: ${missing.join(', ')}`).toEqual([]);
  });

  it('translates every severity, confidence, category, status, and phase', () => {
    for (const severity of severities) expect(severityKo[severity]).toBeTruthy();
    for (const confidence of confidences) expect(confidenceKo[confidence]).toBeTruthy();
    for (const category of categories) expect(categoryKo[category]).toBeTruthy();
    for (const status of findingStatuses) {
      expect(statusKo[status]).toBeTruthy();
      expect(statusHelp[status].length).toBeGreaterThan(5);
    }
    for (const phase of ['Recording', 'Stopped', 'Reloading', 'Analyzing', 'Completed'] as const)
      expect(phaseKo[phase]).toBeTruthy();
  });

  it('describes every performance metric in plain language', () => {
    for (const key of vitalOrder) {
      const definition = vitalDefinitions[key];
      expect(definition.name).toBeTruthy();
      expect(definition.plain.length).toBeGreaterThan(10);
      expect(definition.missingReason.length).toBeGreaterThan(10);
      expect(definition.thresholds[0]).toBeLessThan(definition.thresholds[1]);
    }
  });
});

describe('privacy invariants', () => {
  const backgroundSources = sourceFiles('src/background').map((file) => readFileSync(file, 'utf8'));

  it('never stores response bodies or raw credentials in the history store', () => {
    const history = readFileSync('src/background/historyStore.ts', 'utf8');
    for (const forbidden of ['responseHeaders', 'requestHeaders', 'body', 'cookie', 'snippet'])
      expect(history.toLowerCase()).not.toContain(`${forbidden.toLowerCase()}:`);
  });

  it('keeps every storage write wrapped so a failure cannot stop a scan', () => {
    const index = backgroundSources.join('\n');
    // 기록 저장은 반드시 예외를 삼키는 경로 안에서 호출되어야 합니다.
    expect(index).toContain('async function recordHistory');
    const recordBlock = index.slice(index.indexOf('async function recordHistory'));
    expect(recordBlock.slice(0, 400)).toContain('try {');
    expect(recordBlock.slice(0, 400)).toContain('catch');
  });
});
