import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, setValue } from './render';
import { Button, IconButton } from '../src/ui/components/Button';
import { Icon } from '../src/ui/components/Icon';
import { Dialog } from '../src/ui/components/Dialog';
import { OverflowMenu } from '../src/ui/components/Menu';
import { EmptyState, FilterChips, SearchField } from '../src/ui/components/Controls';
import {
  FilterPresetBar,
  filtersToPreset,
  isSamePreset,
  presetToFilters,
} from '../src/ui/components/FilterPresets';
import { FindingRow } from '../src/panel/components/FindingRow';
import { FindingDetail } from '../src/panel/components/FindingDetail';
import { HistoryView } from '../src/panel/views/HistoryView';
import { createFinding } from '../src/core/findings';
import { emptyFilterState } from '../src/core/filters';
import { issueKey } from '../src/core/history';
import type { ScanHistoryEntry } from '../src/background/historyStore';
import type { Finding } from '../src/types/finding';

function historyEntry(overrides: Partial<ScanHistoryEntry>): ScanHistoryEntry {
  return {
    id: 'https://example.test 1',
    origin: 'https://example.test',
    targetUrl: 'https://example.test/',
    startedAt: 1,
    completedAt: 2,
    durationMs: 1_000,
    score: 80,
    label: '주의',
    pagesScanned: 1,
    httpRequests: 0,
    totalFindings: 0,
    severityCounts: {},
    categoryCounts: {},
    fingerprints: [],
    issueKeys: [],
    ...overrides,
  };
}

const mounted: Array<{ unmount: () => void }> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()?.unmount();
});

function mount(element: React.ReactElement): ReturnType<typeof render> {
  const result = render(element);
  mounted.push(result);
  return result;
}

const finding: Finding = createFinding({
  ruleId: 'a11y.image-alt',
  title: 'Image has no alt attribute',
  description: 'The image does not expose a text alternative.',
  whyItMatters: 'Screen readers cannot determine the image purpose.',
  category: 'Accessibility',
  severity: 'High',
  confidence: 'Confirmed',
  url: 'https://example.test/page',
  origin: 'https://example.test',
  selector: '#hero img',
  evidence: { summary: 'img is missing an alt attribute' },
  recommendation: 'Add meaningful alt text.',
  references: ['https://example.test/docs'],
});

describe('Button', () => {
  it('renders the requested variant and reports why it is disabled', () => {
    const view = mount(
      <Button variant="danger" disabled disabledReason="진행 중인 검사가 없습니다.">
        중지
      </Button>,
    );
    const button = view.findButton('중지')!;
    expect(button.className).toContain('btn-danger');
    expect(button.disabled).toBe(true);
    expect(button.title).toBe('진행 중인 검사가 없습니다.');
    // 이유가 화면 낭독기에도 전달되어야 합니다.
    expect(button.textContent).toContain('진행 중인 검사가 없습니다.');
  });

  it('does not fire while loading', () => {
    const onClick = vi.fn();
    const view = mount(
      <Button loading onClick={onClick}>
        검사
      </Button>,
    );
    view.click(view.findButton('검사'));
    expect(onClick).not.toHaveBeenCalled();
    expect(view.all('.btn-spinner')).toHaveLength(1);
  });

  it('gives icon-only buttons an accessible name and hides the glyph', () => {
    const view = mount(
      <IconButton label="상세 설명 닫기" onClick={() => {}}>
        <Icon name="close" />
      </IconButton>,
    );
    const button = view.findButton('상세 설명 닫기')!;
    expect(button.getAttribute('aria-label')).toBe('상세 설명 닫기');
    expect(view.all('svg')[0].getAttribute('aria-hidden')).toBe('true');
  });
});

describe('Dialog', () => {
  it('renders nothing while closed', () => {
    const view = mount(<Dialog open={false} title="확인" onClose={() => {}} />);
    expect(view.container.textContent).toBe('');
  });

  it('exposes dialog semantics, moves focus inside, and closes on Escape', () => {
    const onClose = vi.fn();
    const view = mount(
      <Dialog
        open
        title="기준선을 비울까요?"
        description="되돌릴 수 없습니다."
        onClose={onClose}
      />,
    );
    const dialog = view.all('[role="dialog"]')[0];
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy();
    expect(dialog.contains(document.activeElement)).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(onClose).toHaveBeenCalled();
  });

  it('runs the confirm action only when one is provided', () => {
    const onConfirm = vi.fn();
    const view = mount(
      <Dialog open title="삭제" confirmLabel="삭제" onConfirm={onConfirm} onClose={() => {}} />,
    );
    view.click(view.findButton('삭제'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe('OverflowMenu', () => {
  it('opens, exposes menu roles, and runs the chosen item', () => {
    const run = vi.fn();
    const view = mount(
      <OverflowMenu
        items={[
          { id: 'a', label: '새로고침 후 검사', run },
          {
            id: 'b',
            label: '사이트 내부 탐색',
            disabled: true,
            disabledReason: '권한 필요',
            run: vi.fn(),
          },
        ]}
      />,
    );
    const trigger = view.findButton('더보기')!;
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    view.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(view.all('[role="menuitem"]')).toHaveLength(2);
    const disabled = view.findButton('사이트 내부 탐색') as HTMLButtonElement;
    expect(disabled.disabled).toBe(true);
    expect(disabled.title).toBe('권한 필요');
    view.click(view.findButton('새로고침 후 검사'));
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('Controls', () => {
  it('announces the search result count and clears the query', () => {
    const onChange = vi.fn();
    const view = mount(
      <SearchField label="발견 사항 검색" value="alt" resultCount={7} onChange={onChange} />,
    );
    expect(view.findByText('검색 결과 7건')?.getAttribute('aria-live')).toBe('polite');
    view.click(view.findButton('검색어 지우기'));
    expect(onChange).toHaveBeenCalledWith('');
  });

  it('clears a single filter or all of them from the chips', () => {
    const clearOne = vi.fn();
    const clearAll = vi.fn();
    const view = mount(
      <FilterChips
        filters={[{ id: 'severity', label: '중요도 높음', clear: clearOne }]}
        onClearAll={clearAll}
      />,
    );
    view.click(view.findButton('중요도 높음 필터 해제'));
    expect(clearOne).toHaveBeenCalled();
    view.click(view.findButton('필터 초기화'));
    expect(clearAll).toHaveBeenCalled();
  });

  it('renders an empty state with an optional action', () => {
    const view = mount(
      <EmptyState
        title="표시할 발견 사항이 없습니다"
        description="검사 결과가 보안을 보장하지는 않습니다."
        action={<Button>필터 초기화</Button>}
      />,
    );
    expect(view.findByText('표시할 발견 사항이 없습니다')).toBeTruthy();
    expect(view.findButton('필터 초기화')).toBeTruthy();
  });
});

describe('FilterPresetBar', () => {
  const filters = { ...emptyFilterState, severity: 'High' as const, query: 'alt' };

  it('cannot save when no filter is active', () => {
    const view = mount(
      <FilterPresetBar
        presets={[]}
        filters={emptyFilterState}
        canSave={false}
        onApply={vi.fn()}
        onChange={vi.fn()}
        onNotify={vi.fn()}
      />,
    );
    expect((view.findButton('현재 필터 저장') as HTMLButtonElement).disabled).toBe(true);
  });

  it('saves the current filter under a name', () => {
    const onChange = vi.fn();
    const onNotify = vi.fn();
    const view = mount(
      <FilterPresetBar
        presets={[]}
        filters={filters}
        canSave
        onApply={vi.fn()}
        onChange={onChange}
        onNotify={onNotify}
      />,
    );
    view.click(view.findButton('현재 필터 저장'));
    setValue(view.all<HTMLInputElement>('input[type="text"]')[0], '지금 고칠 문제');
    view.click(view.findButton('저장'));
    expect(onChange).toHaveBeenCalledTimes(1);
    const saved = onChange.mock.calls[0][0][0];
    expect(saved.name).toBe('지금 고칠 문제');
    expect(saved.severity).toBe('High');
    expect(saved.query).toBe('alt');
    expect(onNotify).toHaveBeenCalledWith('success', expect.stringContaining('지금 고칠 문제'));
  });

  it('applies and deletes an existing preset', () => {
    const preset = filtersToPreset('중요만', filters);
    const onApply = vi.fn();
    const onChange = vi.fn();
    const view = mount(
      <FilterPresetBar
        presets={[preset]}
        filters={emptyFilterState}
        canSave={false}
        onApply={onApply}
        onChange={onChange}
        onNotify={vi.fn()}
      />,
    );
    view.click(view.findButton('중요만'));
    expect(onApply).toHaveBeenCalledWith(preset);
    view.click(view.findButton('중요만 프리셋 삭제'));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('marks the preset that matches the current filter as pressed', () => {
    const preset = filtersToPreset('중요만', filters);
    const view = mount(
      <FilterPresetBar
        presets={[preset]}
        filters={filters}
        canSave
        onApply={vi.fn()}
        onChange={vi.fn()}
        onNotify={vi.fn()}
      />,
    );
    expect(view.findButton('중요만')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('round-trips a preset back into filter state', () => {
    const preset = filtersToPreset('보관', filters);
    expect(presetToFilters(preset)).toEqual({ ...filters, query: 'alt' });
    expect(isSamePreset(preset, filters)).toBe(true);
    expect(isSamePreset(preset, emptyFilterState)).toBe(false);
  });
});

describe('FindingRow', () => {
  it('shows the Korean severity label next to the shape marker, not colour alone', () => {
    const view = mount(
      <FindingRow finding={finding} selected={false} viewMode="simple" isNew onSelect={vi.fn()} />,
    );
    const pill = view.all('.pill-sev-High')[0];
    expect(pill.textContent).toBe('높음');
    expect(view.findByText('새 문제')).toBeTruthy();
    // 쉬운 보기에서는 규칙 ID를 노출하지 않습니다.
    expect(view.container.textContent).not.toContain('a11y.image-alt');
  });

  it('shows the rule id and selector in developer view', () => {
    const view = mount(
      <FindingRow
        finding={finding}
        selected
        viewMode="developer"
        isNew={false}
        onSelect={vi.fn()}
      />,
    );
    expect(view.container.textContent).toContain('a11y.image-alt');
    expect(view.container.textContent).toContain('#hero img');
    expect(view.all('.finding-row')[0].getAttribute('aria-current')).toBe('true');
  });
});

describe('FindingDetail', () => {
  function detail(overrides: Partial<React.ComponentProps<typeof FindingDetail>> = {}) {
    return mount(
      <FindingDetail
        finding={finding}
        viewMode="simple"
        isNew
        position={{ index: 2, total: 9 }}
        canHighlight
        onClose={vi.fn()}
        onPrevious={vi.fn()}
        onNext={vi.fn()}
        onCopy={vi.fn()}
        onStatusChange={vi.fn()}
        onSuppress={vi.fn()}
        onHighlight={vi.fn()}
        {...overrides}
      />,
    );
  }

  it('shows the position and moves to the previous or next finding', () => {
    const onPrevious = vi.fn();
    const onNext = vi.fn();
    const view = detail({ onPrevious, onNext });
    expect(view.findByText('3 / 9')).toBeTruthy();
    view.click(view.findButton('이전 발견 사항'));
    view.click(view.findButton('다음 발견 사항'));
    expect(onPrevious).toHaveBeenCalled();
    expect(onNext).toHaveBeenCalled();
  });

  it('separates plain-language and technical copy', () => {
    const onCopy = vi.fn();
    const view = detail({ onCopy });
    view.click(view.findButton('쉬운 설명 복사'));
    view.click(view.findButton('기술 정보 복사'));
    expect(onCopy).toHaveBeenCalledTimes(2);
    const [plainText, plainLabel] = onCopy.mock.calls[0];
    const [technicalText] = onCopy.mock.calls[1];
    expect(plainLabel).toBe('쉬운 설명');
    expect(plainText).not.toContain('a11y.image-alt');
    expect(technicalText).toContain('ruleId: a11y.image-alt');
  });

  it('records a status change', () => {
    const onStatusChange = vi.fn();
    const view = detail({ onStatusChange });
    // 라디오는 클릭으로 선택합니다.
    view.click(view.all<HTMLInputElement>('.drawer-status input').at(-1));
    expect(onStatusChange).toHaveBeenCalledWith('resolved');
  });

  it('disables highlighting when the page is not reachable', () => {
    const view = detail({ canHighlight: false });
    const button = view.findButton('화면에서 찾기') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.title).toContain('연결');
  });

  it('keeps the technical block collapsed in simple view and open in developer view', () => {
    const simple = detail();
    expect(simple.all<HTMLDetailsElement>('.drawer-technical')[0].open).toBe(false);
    simple.unmount();
    mounted.pop();
    const developer = detail({ viewMode: 'developer' });
    expect(developer.all<HTMLDetailsElement>('.drawer-technical')[0].open).toBe(true);
  });
});

describe('HistoryView', () => {
  const older = historyEntry({
    id: 'old',
    startedAt: 1_000,
    score: 40,
    label: '위험',
    totalFindings: 3,
    fingerprints: [finding.fingerprint],
    issueKeys: [issueKey(finding)],
  });
  const newer = historyEntry({
    id: 'new',
    startedAt: 2_000,
    score: 70,
    label: '개선 필요',
    totalFindings: 2,
    fingerprints: [],
    issueKeys: [],
  });

  function history(overrides: Partial<React.ComponentProps<typeof HistoryView>> = {}) {
    return mount(
      <HistoryView
        origin="https://example.test"
        history={[newer, older]}
        loading={false}
        findings={[finding]}
        hasCurrentScan
        onSelect={vi.fn()}
        onDelete={vi.fn().mockResolvedValue(undefined)}
        onRefresh={vi.fn()}
        {...overrides}
      />,
    );
  }

  it('explains what is stored when there is no history yet', () => {
    const view = history({ history: [] });
    expect(view.findByText('아직 저장된 검사 기록이 없습니다')).toBeTruthy();
    // 무엇을 저장하고 얼마나 보관하는지 반드시 알려 줍니다.
    expect(view.container.textContent).toContain('지문');
    expect(view.container.textContent).toContain('보관');
    expect(view.container.textContent).toContain('저장하지 않습니다');
  });

  it('shows a loading state instead of an empty one while fetching', () => {
    const view = history({ loading: true, history: [] });
    expect(view.container.textContent).toContain('불러오는 중');
    expect(view.findByText('아직 저장된 검사 기록이 없습니다')).toBeFalsy();
  });

  it('reports added, resolved, unchanged, moved, and recurring counts', () => {
    const view = history();
    const cards = view.all('.history-delta article');
    expect(cards).toHaveLength(5);
    const labels = cards.map((card) => card.textContent);
    expect(labels.join(' ')).toContain('새로 생긴 문제');
    expect(labels.join(' ')).toContain('위치가 바뀐 문제');
    expect(labels.join(' ')).toContain('다시 나타난 문제');
  });

  it('marks a finding that disappeared and came back as recurring', () => {
    const view = history();
    // 최신 기록에는 없고 그 이전 기록에는 있던 문제이므로 재발로 잡혀야 합니다.
    expect(view.all('.history-recurring')).toHaveLength(1);
    expect(view.container.textContent).toContain('고쳤다가 되돌아온 문제');
  });

  it('lets the reader jump from a recurring item to its detail', () => {
    const onSelect = vi.fn();
    const view = history({ onSelect });
    view.click(view.all('.history-recurring button')[0]);
    expect(onSelect).toHaveBeenCalledWith(finding);
  });

  it('confirms before deleting and passes the right scope', () => {
    const onDelete = vi.fn().mockResolvedValue(undefined);
    const view = history({ onDelete });
    view.click(view.findButton('이 사이트 기록 삭제'));
    expect(view.all('[role="dialog"]')).toHaveLength(1);
    expect(onDelete).not.toHaveBeenCalled();
    view.click(view.findButton('삭제'));
    expect(onDelete).toHaveBeenCalledWith('https://example.test');
  });

  it('deletes every origin when asked to', () => {
    const onDelete = vi.fn().mockResolvedValue(undefined);
    const view = history({ onDelete });
    view.click(view.findButton('모든 사이트 기록 삭제'));
    view.click(view.findButton('삭제'));
    expect(onDelete).toHaveBeenCalledWith(undefined);
  });

  it('draws a labelled trend chart with one marker per scan', () => {
    const view = history();
    const chart = view.all('svg[role="img"]')[0];
    expect(chart.getAttribute('aria-label')).toBe('점수 변화 그래프');
    expect(view.all('.trend-point')).toHaveLength(2);
    expect(view.container.textContent).toContain('30점 개선');
  });

  it('hides the comparison when there is no current scan to compare', () => {
    const view = history({ hasCurrentScan: false, findings: [] });
    expect(view.all('.history-compare')).toHaveLength(0);
    expect(view.all('.history-list li')).toHaveLength(2);
  });
});
