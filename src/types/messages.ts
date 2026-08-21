import type { CrawlPreview } from '../crawler/sameOriginCrawler';
import type { ScanHistoryEntry } from '../background/historyStore';
import type { Finding, NetworkRecord, RuleSettings, ScanState, WebVitalsSnapshot } from './finding';

export type RuntimeMessage =
  | { type: 'GET_TAB_CONTEXT'; tabId?: number }
  | { type: 'GET_STATE'; tabId: number }
  | { type: 'GET_SETTINGS' }
  | { type: 'UPDATE_SETTINGS'; settings: RuleSettings }
  | { type: 'START_ADVANCED_CAPTURE'; tabId: number }
  | { type: 'STOP_ADVANCED_CAPTURE'; tabId: number }
  | { type: 'START_SCAN'; tabId: number; url: string }
  | { type: 'PREVIEW_CRAWL'; tabId: number; url: string; maxPages: number; maxDepth: number }
  | { type: 'START_CRAWL'; tabId: number; url: string; maxPages: number; maxDepth: number }
  | {
      type: 'CRAWL_RESULTS';
      url: string;
      findings: Finding[];
      pagesScanned: number;
      analyzerErrors: string[];
    }
  | { type: 'STOP_SCAN'; tabId: number }
  | {
      type: 'CONTENT_RESULTS';
      tabId?: number;
      url: string;
      findings: Finding[];
      metrics: ScanState['metrics'];
      analyzerErrors: string[];
    }
  | {
      type: 'NETWORK_RECORD';
      tabId: number;
      record: NetworkRecord;
      source?: 'devtools' | 'debugger';
    }
  | { type: 'PERFORMANCE_UPDATE'; url: string; snapshot: WebVitalsSnapshot }
  | { type: 'RESET_SCAN'; tabId: number; url: string }
  | { type: 'HIGHLIGHT_ELEMENT'; tabId: number; selector: string }
  | {
      type: 'UPDATE_FINDING_STATUS';
      tabId: number;
      fingerprints: string[];
      status: Finding['status'];
    }
  | { type: 'GET_SCAN_HISTORY'; origin?: string }
  | { type: 'DELETE_SCAN_HISTORY'; origin?: string }
  | { type: 'SPA_NAVIGATION'; url: string };

export interface TabContext {
  tabId?: number;
  title: string;
  url: string;
  origin: string;
  supported: boolean;
  permissionGranted: boolean;
  cookiePermissionGranted: boolean;
  advancedBuildAvailable: boolean;
  advancedCaptureActive: boolean;
}

export type RuntimeResponse =
  | {
      ok: true;
      context?: TabContext;
      state?: ScanState;
      settings?: RuleSettings;
      crawlPreview?: CrawlPreview;
      message?: string;
      /** 화면 성능 측정을 계속할지 여부. false면 콘텐츠 스크립트가 주기 측정을 멈춥니다. */
      tracking?: boolean;
      /** 상태가 실제로 바뀐 발견 사항 수 */
      changed?: number;
      /** 로컬에 보관된 검사 기록 요약 */
      history?: ScanHistoryEntry[];
      /** 삭제된 검사 기록 수 */
      deleted?: number;
    }
  | { ok: false; error: string };
