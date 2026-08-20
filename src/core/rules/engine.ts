import { createFinding } from '../findings';
import type { Finding } from '../../types/finding';
import type { Rule } from './types';

export interface RuleRunResult {
  findings: Finding[];
  errors: string[];
}

export class RuleEngine<T> {
  readonly #rules: Rule<T>[] = [];

  register(rule: Rule<T>): this {
    if (this.#rules.some((candidate) => candidate.metadata.id === rule.metadata.id))
      throw new Error(`Duplicate rule id: ${rule.metadata.id}`);
    this.#rules.push(rule);
    return this;
  }

  analyze(input: T): RuleRunResult {
    const result: RuleRunResult = { findings: [], errors: [] };
    for (const rule of this.#rules) {
      try {
        result.findings.push(...rule.analyze(input).map(createFinding));
      } catch (error) {
        result.errors.push(
          `${rule.metadata.id} failed: ${error instanceof Error ? error.message : 'unknown error'}`,
        );
      }
    }
    return result;
  }
}
