import React, { useEffect, useId, useMemo, useState } from 'react';
import type { Finding, RuleSettings, ScanPreset } from '../../types/finding';
import {
  applyScanPreset,
  defaultRuleSettings,
  normalizeRuleSettings,
  ruleSettingLimits,
} from '../../core/settings';
import { ruleLabelKo } from '../../ui/korean';
import { describeBytes, formatCount } from '../../ui/format';
import { Button } from '../../ui/components/Button';
import { Icon } from '../../ui/components/Icon';
import { EmptyState, InfoHint, SearchField } from '../../ui/components/Controls';
import { Dialog } from '../../ui/components/Dialog';
import { SegmentedControl } from '../../ui/components/Controls';
import type { UiPreferences } from '../../ui/preferences';

export const presetCopy: Record<ScanPreset, { label: string; description: string }> = {
  quick: {
    label: '빠른 검사',
    description: '현재 화면만 짧게 확인합니다. 큰 사이트에서 가장 빠릅니다.',
  },
  standard: {
    label: '표준 검사',
    description: '속도와 확인 범위가 균형 잡힌 기본값입니다.',
  },
  thorough: {
    label: '정밀 검사',
    description: '삽입 화면과 웹 구성요소까지 넓게 확인합니다. 시간이 가장 오래 걸립니다.',
  },
};

type NumberKey = keyof typeof ruleSettingLimits;

interface NumberFieldProps {
  id: NumberKey;
  label: string;
  unit: string;
  hint?: string;
  bytes?: boolean;
  value: number;
  onChange: (value: number) => void;
}

function NumberField({
  id,
  label,
  unit,
  hint,
  bytes,
  value,
  onChange,
}: NumberFieldProps): React.JSX.Element {
  const fieldId = useId();
  const errorId = `${fieldId}-error`;
  const helpId = `${fieldId}-help`;
  const limits = ruleSettingLimits[id];
  const invalid = !Number.isFinite(value) || value < limits.min || value > limits.max;
  return (
    <div className="setting-field">
      <label htmlFor={fieldId}>
        {label}
        {hint && <InfoHint text={hint} />}
      </label>
      <div className="setting-input">
        <input
          id={fieldId}
          type="number"
          inputMode="numeric"
          value={Number.isFinite(value) ? value : ''}
          min={limits.min}
          max={limits.max}
          aria-invalid={invalid}
          aria-describedby={invalid ? errorId : helpId}
          onChange={(event) => onChange(Number(event.target.value))}
        />
        <span className="setting-unit">{unit}</span>
      </div>
      {invalid ? (
        <small id={errorId} className="error">
          {formatCount(limits.min)}~{formatCount(limits.max)} 사이의 값을 입력하세요.
        </small>
      ) : (
        <small id={helpId} className="muted">
          {bytes
            ? describeBytes(value)
            : `허용 범위 ${formatCount(limits.min)}~${formatCount(limits.max)} ${unit}`}
        </small>
      )}
    </div>
  );
}

export interface SettingsViewProps {
  settings: RuleSettings;
  findings: Finding[];
  preferences: UiPreferences;
  updatePreferences: (patch: Partial<UiPreferences>) => void;
  onSave: (next: RuleSettings) => Promise<void>;
  onNotify: (tone: 'success' | 'error' | 'info', message: string) => void;
}

export function SettingsView({
  settings,
  findings,
  preferences,
  updatePreferences,
  onSave,
  onNotify,
}: SettingsViewProps): React.JSX.Element {
  const [draft, setDraft] = useState(settings);
  const [ruleQuery, setRuleQuery] = useState('');
  const [confirm, setConfirm] = useState<'baseline' | 'clearBaseline' | 'reset' | null>(null);
  useEffect(() => setDraft(settings), [settings]);

  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(settings),
    [draft, settings],
  );
  const valid = useMemo(
    () =>
      (Object.keys(ruleSettingLimits) as NumberKey[]).every((key) => {
        const value = draft[key];
        const limits = ruleSettingLimits[key];
        return Number.isFinite(value) && value >= limits.min && value <= limits.max;
      }),
    [draft],
  );

  const number = (key: NumberKey, label: string, unit: string, hint?: string, bytes?: boolean) => (
    <NumberField
      id={key}
      label={label}
      unit={unit}
      hint={hint}
      bytes={bytes}
      value={draft[key]}
      onChange={(value) => setDraft({ ...draft, [key]: value })}
    />
  );

  const suppressed = useMemo(
    () =>
      draft.suppressedRuleIds.filter((ruleId) =>
        ruleQuery
          ? `${ruleId} ${ruleLabelKo(ruleId, 'Security')}`
              .toLowerCase()
              .includes(ruleQuery.toLowerCase())
          : true,
      ),
    [draft.suppressedRuleIds, ruleQuery],
  );

  const save = async (next: RuleSettings): Promise<void> => {
    await onSave(normalizeRuleSettings(next));
  };

  const exportSettings = (): void => {
    const blob = new Blob([JSON.stringify({ tool: 'SearchDev', settings: draft }, null, 2)], {
      type: 'application/json',
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'searchdev-settings.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1_000);
    onNotify('success', '검사 설정을 파일로 저장했습니다.');
  };

  const importSettings = (file: File): void => {
    void file
      .text()
      .then((text) => {
        const parsed = JSON.parse(text) as { settings?: Partial<RuleSettings> };
        setDraft(normalizeRuleSettings(parsed.settings ?? (parsed as Partial<RuleSettings>)));
        onNotify('info', '설정을 불러왔습니다. 확인한 뒤 “설정 저장”을 눌러 주세요.');
      })
      .catch(() => onNotify('error', '설정 파일을 읽지 못했습니다. JSON 형식인지 확인해 주세요.'));
  };

  return (
    <div className="settings-view">
      <section className="card settings-card">
        <h2>화면 표시</h2>
        <p className="muted">결과를 어떻게 보여 줄지 정합니다. 검사 방식은 바뀌지 않습니다.</p>
        <div className="setting-row">
          <span id="view-mode-label">보기 방식</span>
          <SegmentedControl
            label="보기 방식"
            value={preferences.viewMode}
            onChange={(viewMode) => updatePreferences({ viewMode })}
            options={[
              { value: 'simple', label: '쉬운 보기', hint: '쉬운 한국어와 우선 조치 위주' },
              {
                value: 'developer',
                label: '개발자 보기',
                hint: '규칙 ID, 위치, 원시 근거, 헤더까지 표시',
              },
            ]}
          />
        </div>
        <div className="setting-row">
          <span>테마</span>
          <SegmentedControl
            label="테마"
            value={preferences.theme}
            onChange={(theme) => updatePreferences({ theme })}
            options={[
              { value: 'system', label: '자동' },
              { value: 'light', label: '밝게' },
              { value: 'dark', label: '어둡게' },
            ]}
          />
        </div>
        <div className="setting-row">
          <span>기준선으로 숨긴 항목</span>
          <label className="setting-toggle">
            <input
              type="checkbox"
              checked={preferences.showBaselineHidden}
              onChange={(event) => updatePreferences({ showBaselineHidden: event.target.checked })}
            />
            목록에 함께 표시
          </label>
        </div>
      </section>

      <section className="card settings-card preset-card">
        <h2>검사 프리셋</h2>
        <p className="muted">
          대부분의 경우 아래 세 가지 중 하나만 고르면 됩니다. 아래 고급 설정 값이 함께 바뀝니다.
        </p>
        <div className="preset-options" role="radiogroup" aria-label="검사 프리셋">
          {(Object.keys(presetCopy) as ScanPreset[]).map((preset) => (
            <label key={preset} className={draft.scanPreset === preset ? 'is-selected' : ''}>
              <input
                type="radio"
                name="scan-preset"
                checked={draft.scanPreset === preset}
                onChange={() => setDraft(applyScanPreset(draft, preset))}
              />
              <span>
                <strong>{presetCopy[preset].label}</strong>
                <small>{presetCopy[preset].description}</small>
                <small className="muted">
                  화면 요소 {formatCount(applyScanPreset(draft, preset).maxDomNodes)}개 · 탐색 시간{' '}
                  {formatCount(applyScanPreset(draft, preset).domTimeBudgetMs)}ms
                </small>
              </span>
            </label>
          ))}
        </div>
      </section>

      <details className="advanced-settings">
        <summary>
          고급 설정
          <span className="muted"> — 판정 기준을 직접 조정해야 할 때만 사용하세요</span>
        </summary>
        <div className="advanced-settings-grid">
          <section className="card settings-card">
            <h3>통신 판정 기준</h3>
            {number(
              'slowRequestMs',
              '느린 요청 기준',
              'ms',
              '이 시간을 넘으면 느린 요청으로 봅니다.',
            )}
            {number('verySlowRequestMs', '매우 느린 요청 기준', 'ms')}
            {number('largeScriptBytes', '큰 자바스크립트 파일', 'byte', undefined, true)}
            {number('largeImageBytes', '큰 이미지 파일', 'byte', undefined, true)}
            {number('largeOtherBytes', '기타 큰 파일', 'byte', undefined, true)}
          </section>
          <section className="card settings-card">
            <h3>화면 구조 탐색 예산</h3>
            {number('maxDomNodes', '화면 요소 한도', '개')}
            {number('maxDomDepth', '중첩 깊이 한도', '단계')}
            {number(
              'maxShadowRoots',
              '웹 구성요소 한도',
              '개',
              '섀도우 DOM은 웹 구성요소 내부를 바깥과 분리해 관리하는 숨은 화면 구조입니다.',
            )}
            {number(
              'maxSameOriginFrames',
              '같은 사이트 삽입 화면 한도',
              '개',
              'iframe은 현재 페이지 안에 다른 페이지를 삽입한 영역입니다.',
            )}
            {number('domTimeBudgetMs', '탐색 시간 한도', 'ms')}
          </section>
        </div>
      </details>

      <section className="card settings-card">
        <h2>숨긴 규칙</h2>
        <p className="muted">
          숨긴 규칙은 목록과 점수에서 모두 제외됩니다. 언제든 여기서 다시 보이게 할 수 있습니다.
        </p>
        {draft.suppressedRuleIds.length ? (
          <>
            <SearchField
              label="숨긴 규칙 검색"
              placeholder="규칙 검색…"
              value={ruleQuery}
              onChange={setRuleQuery}
            />
            <ul className="rule-list">
              {suppressed.map((ruleId) => (
                <li key={ruleId}>
                  <span>
                    <strong>{ruleLabelKo(ruleId, 'Security')}</strong>
                    <code className="mono muted">{ruleId}</code>
                  </span>
                  <Button
                    size="sm"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        suppressedRuleIds: draft.suppressedRuleIds.filter((id) => id !== ruleId),
                      })
                    }
                  >
                    다시 보이기
                  </Button>
                </li>
              ))}
              {!suppressed.length && <li className="muted">검색 결과가 없습니다.</li>}
            </ul>
          </>
        ) : (
          <p className="muted">숨긴 규칙이 없습니다.</p>
        )}
      </section>

      <section className="card settings-card">
        <h2>기준선</h2>
        <p className="muted">
          기준선은 “이미 알고 있는 문제” 목록입니다. 기준선에 담긴 항목은 새 문제로 표시되지 않고
          점수 계산에서도 빠지므로, 이번에 새로 생긴 문제만 골라 볼 수 있습니다.
        </p>
        <p>
          현재 기준선에 <strong>{formatCount(draft.baselineFingerprints.length)}건</strong>이
          저장되어 있습니다. 지금 화면에는 <strong>{formatCount(findings.length)}건</strong>의 발견
          사항이 있습니다.
        </p>
        <div className="settings-actions">
          <Button onClick={() => setConfirm('baseline')} disabled={!findings.length}>
            현재 결과를 기준선으로 저장
          </Button>
          <Button
            onClick={() => setConfirm('clearBaseline')}
            disabled={!draft.baselineFingerprints.length}
          >
            기준선 비우기
          </Button>
        </div>
      </section>

      <section className="card settings-card">
        <h2>설정 파일</h2>
        <p className="muted">
          같은 기준을 다른 컴퓨터에서도 쓰고 싶을 때 사용합니다. 검사 결과는 포함되지 않습니다.
        </p>
        <div className="settings-actions">
          <Button onClick={exportSettings}>
            <Icon name="download" /> 설정 내보내기
          </Button>
          <label className="btn">
            설정 가져오기
            <input
              type="file"
              accept="application/json,.json"
              className="visually-hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) importSettings(file);
                event.target.value = '';
              }}
            />
          </label>
          <Button variant="ghost" onClick={() => setConfirm('reset')}>
            기본값으로 되돌리기
          </Button>
        </div>
      </section>

      <div className={`settings-bar ${dirty ? 'is-dirty' : ''}`} role="status">
        <span>
          {dirty ? (
            <>
              <Icon name="warning" /> 저장하지 않은 변경 사항이 있습니다
            </>
          ) : (
            <>
              <Icon name="check" /> 모든 변경 사항이 저장되었습니다
            </>
          )}
        </span>
        <div>
          <Button onClick={() => setDraft(settings)} disabled={!dirty}>
            변경 취소
          </Button>
          <Button
            variant="primary"
            disabled={!dirty || !valid}
            disabledReason={!valid ? '허용 범위를 벗어난 값이 있습니다.' : '변경 사항이 없습니다.'}
            onClick={() => void save(draft)}
          >
            설정 저장
          </Button>
        </div>
      </div>

      <Dialog
        open={confirm === 'baseline'}
        title="현재 결과를 기준선으로 저장할까요?"
        confirmLabel="기준선으로 저장"
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          void save({
            ...draft,
            baselineFingerprints: findings.map((finding) => finding.fingerprint),
          });
          setConfirm(null);
        }}
      >
        <p>
          지금 보이는 {formatCount(findings.length)}건이 모두 “이미 알고 있는 문제”로 기록됩니다.
          저장한 뒤에는 이 항목들이 점수 계산과 기본 목록에서 빠지고, 다음 검사에서 새로 생긴 문제만
          눈에 띄게 됩니다.
        </p>
        <p>
          이전 기준선은 교체됩니다. 숨겨진 항목은 “화면 표시 → 기준선으로 숨긴 항목”을 켜면 다시 볼
          수 있습니다.
        </p>
      </Dialog>

      <Dialog
        open={confirm === 'clearBaseline'}
        title="기준선을 비울까요?"
        confirmLabel="비우기"
        tone="danger"
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          void save({ ...draft, baselineFingerprints: [] });
          setConfirm(null);
        }}
      >
        <p>
          저장된 {formatCount(draft.baselineFingerprints.length)}건이 삭제되고, 모든 발견 사항이
          다시 “새 문제”로 표시됩니다. 되돌릴 수 없습니다.
        </p>
      </Dialog>

      <Dialog
        open={confirm === 'reset'}
        title="검사 설정을 기본값으로 되돌릴까요?"
        confirmLabel="기본값으로"
        tone="danger"
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          setDraft({ ...defaultRuleSettings });
          setConfirm(null);
          onNotify('info', '기본값을 불러왔습니다. “설정 저장”을 눌러야 적용됩니다.');
        }}
      >
        <p>
          판정 기준, 탐색 예산, 숨긴 규칙, 기준선이 모두 초기 상태로 돌아갑니다. 저장을 누르기
          전까지는 적용되지 않습니다.
        </p>
      </Dialog>
    </div>
  );
}

export function SettingsEmpty(): React.JSX.Element {
  return <EmptyState title="설정을 불러오는 중입니다" />;
}
