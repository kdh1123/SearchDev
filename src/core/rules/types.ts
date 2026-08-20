import type { Finding, FindingCategory, Severity } from '../../types/finding';

export interface RuleMetadata {
  id: string;
  title: string;
  category: FindingCategory;
  defaultSeverity: Severity;
  description: string;
  recommendation: string;
  references: string[];
}

export interface Rule<T> {
  metadata: RuleMetadata;
  analyze(input: T): Omit<Finding, 'id' | 'fingerprint' | 'timestamp' | 'occurrences' | 'status'>[];
}
