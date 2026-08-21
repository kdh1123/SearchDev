import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from './Icon';
import { Button } from './Button';

export type NoticeTone = 'success' | 'info' | 'warning' | 'error';

export interface Notice {
  id: number;
  tone: NoticeTone;
  message: string;
  /** 실행 취소처럼 알림에서 바로 수행할 수 있는 동작 */
  action?: { label: string; run: () => void };
}

const toneIcon: Record<NoticeTone, IconName> = {
  success: 'check',
  info: 'info',
  warning: 'warning',
  error: 'error',
};
const toneLabel: Record<NoticeTone, string> = {
  success: '완료',
  info: '안내',
  warning: '주의',
  error: '오류',
};
/** 성공·안내는 스스로 사라지고, 주의·오류는 사용자가 닫을 때까지 남습니다. */
const autoDismissMs: Record<NoticeTone, number> = {
  success: 4_000,
  info: 6_000,
  warning: 0,
  error: 0,
};

export interface NoticeApi {
  notices: Notice[];
  push: (tone: NoticeTone, message: string, action?: Notice['action']) => void;
  dismiss: (id: number) => void;
  clear: () => void;
}

export function useNotices(max = 4): NoticeApi {
  const [notices, setNotices] = useState<Notice[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
    setNotices((current) => current.filter((notice) => notice.id !== id));
  }, []);

  const push = useCallback<NoticeApi['push']>(
    (tone, message, action) => {
      if (!message) return;
      const id = nextId.current++;
      setNotices((current) => {
        // 같은 내용이 반복될 때 목록이 길어지지 않도록 중복을 걸러 냅니다.
        const withoutDuplicate = current.filter((notice) => notice.message !== message);
        return [...withoutDuplicate, { id, tone, message, action }].slice(-max);
      });
      const delay = autoDismissMs[tone];
      if (delay)
        timers.current.set(
          id,
          setTimeout(() => dismiss(id), delay),
        );
    },
    [dismiss, max],
  );

  const clear = useCallback(() => {
    timers.current.forEach((timer) => clearTimeout(timer));
    timers.current.clear();
    setNotices([]);
  }, []);

  const timersRef = timers;
  useEffect(() => () => timersRef.current.forEach((timer) => clearTimeout(timer)), [timersRef]);

  return { notices, push, dismiss, clear };
}

export function NoticeStack({ notices, dismiss }: Pick<NoticeApi, 'notices' | 'dismiss'>) {
  return (
    <div className="sd-notices" role="region" aria-label="알림">
      {notices.map((notice) => (
        <div
          key={notice.id}
          className={`sd-notice sd-notice-${notice.tone}`}
          role={notice.tone === 'error' ? 'alert' : 'status'}
          aria-live={notice.tone === 'error' ? 'assertive' : 'polite'}
        >
          <Icon name={toneIcon[notice.tone]} />
          <div>
            <strong>{toneLabel[notice.tone]}</strong>
            <p>{notice.message}</p>
          </div>
          {notice.action && (
            <Button
              size="sm"
              onClick={() => {
                notice.action?.run();
                dismiss(notice.id);
              }}
            >
              {notice.action.label}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="btn-icon"
            aria-label="알림 닫기"
            onClick={() => dismiss(notice.id)}
          >
            <Icon name="close" size={14} />
          </Button>
        </div>
      ))}
    </div>
  );
}
