import { describe, expect, it } from 'vitest';
import { RuleEngine } from '../src/core/rules/engine';
import type { Rule } from '../src/core/rules/types';

const metadata = {
  id: 'test.ok',
  title: 'Test',
  category: 'DOM' as const,
  defaultSeverity: 'Low' as const,
  description: 'test',
  recommendation: 'fix',
  references: [],
};

describe('RuleEngine', () => {
  it('runs plugins and isolates analyzer failures', () => {
    const ok: Rule<string> = {
      metadata,
      analyze: (url) => [
        {
          ruleId: metadata.id,
          title: metadata.title,
          description: metadata.description,
          whyItMatters: 'reason',
          category: metadata.category,
          severity: metadata.defaultSeverity,
          confidence: 'Confirmed',
          url,
          origin: new URL(url).origin,
          evidence: { summary: 'evidence' },
          recommendation: metadata.recommendation,
          references: [],
        },
      ],
    };
    const broken: Rule<string> = {
      metadata: { ...metadata, id: 'test.broken' },
      analyze: () => {
        throw new Error('broken');
      },
    };
    const result = new RuleEngine<string>()
      .register(ok)
      .register(broken)
      .analyze('https://example.test');
    expect(result.findings).toHaveLength(1);
    expect(result.errors[0]).toContain('test.broken failed');
  });
  it('rejects duplicate rule identifiers', () => {
    const rule: Rule<string> = { metadata, analyze: () => [] };
    const engine = new RuleEngine<string>().register(rule);
    expect(() => engine.register(rule)).toThrow('Duplicate rule id');
  });
});
