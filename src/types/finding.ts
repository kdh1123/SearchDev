export const severities = ['Critical', 'High', 'Medium', 'Low', 'Info'] as const;
export const confidences = ['Confirmed', 'Likely', 'Potential'] as const;
export const categories = [
  'Errors',
  'Network',
  'DOM',
  'Accessibility',
  'Security',
  'Privacy',
  'Performance',
  'JavaScript',
] as const;

export type Severity = (typeof severities)[number];
export type Confidence = (typeof confidences)[number];
export type FindingCategory = (typeof categories)[number];

export interface Evidence {
  summary: string;
  snippet?: string;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface Finding {
  id: string;
  fingerprint: string;
  ruleId: string;
  title: string;
  description: string;
  whyItMatters: string;
  category: FindingCategory;
  severity: Severity;
  confidence: Confidence;
  status: 'open' | 'acknowledged' | 'resolved';
  url: string;
  origin: string;
  evidence: Evidence;
  selector?: string;
  sourceFile?: string;
  line?: number;
  column?: number;
  requestId?: string;
  recommendation: string;
  references: string[];
  timestamp: number;
  occurrences: number;
}

export type ScanPhase = 'Recording' | 'Stopped' | 'Reloading' | 'Analyzing' | 'Completed';

export interface ScanMetrics {
  pagesScanned: number;
  httpRequests: number;
  errors: number;
  warnings: number;
  startedAt?: number;
  completedAt?: number;
  navigation?: {
    ttfb?: number;
    domContentLoaded?: number;
    load?: number;
    fcp?: number;
    lcp?: number;
    cls?: number;
    inp?: number;
  };
}

export interface ScanState {
  tabId: number;
  targetUrl: string;
  origin: string;
  phase: ScanPhase;
  findings: Finding[];
  networkRecords: NetworkRecord[];
  metrics: ScanMetrics;
  analyzerErrors: string[];
}

export interface NetworkRecord {
  requestId: string;
  url: string;
  method: string;
  status: number;
  statusText: string;
  mimeType: string;
  startedAt: number;
  duration: number;
  transferSize: number;
  resourceSize: number;
  protocol?: string;
  fromCache: boolean;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
}
