import React, { useId } from 'react';
import { Button } from './Button';
import { Icon } from './Icon';
import { useFocusTrap } from '../hooks/useFocusTrap';

export interface DialogProps {
  open: boolean;
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
  busy?: boolean;
  onConfirm?: () => void;
  onClose: () => void;
}

/** 되돌리기 어려운 작업을 실행하기 전에 사용하는 접근성 있는 확인 대화 상자입니다. */
export function Dialog({
  open,
  title,
  description,
  children,
  confirmLabel = '확인',
  cancelLabel = '취소',
  tone = 'default',
  busy,
  onConfirm,
  onClose,
}: DialogProps): React.JSX.Element | null {
  const titleId = useId();
  const descriptionId = useId();
  const containerRef = useFocusTrap<HTMLDivElement>(open, onClose);
  if (!open) return null;
  return (
    <div
      className="sd-scrim"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        className="sd-dialog card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        ref={containerRef}
        tabIndex={-1}
      >
        <header className="sd-dialog-head">
          <h2 id={titleId}>{title}</h2>
          <Button variant="ghost" className="btn-icon" aria-label="닫기" onClick={onClose}>
            <Icon name="close" />
          </Button>
        </header>
        <div className="sd-dialog-body">
          {description && <p id={descriptionId}>{description}</p>}
          {children}
        </div>
        <footer className="sd-dialog-foot">
          <Button onClick={onClose}>{cancelLabel}</Button>
          {onConfirm && (
            <Button
              variant={tone === 'danger' ? 'danger' : 'primary'}
              loading={busy}
              onClick={onConfirm}
            >
              {confirmLabel}
            </Button>
          )}
        </footer>
      </div>
    </div>
  );
}
