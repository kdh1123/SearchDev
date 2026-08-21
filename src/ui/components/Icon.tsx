import React from 'react';

/**
 * 인라인 SVG 아이콘. 외부 아이콘 라이브러리를 추가하지 않기 위해 필요한 모양만 직접 그립니다.
 * 아이콘은 언제나 장식 요소이므로 aria-hidden 처리하고, 의미는 버튼의 접근 가능한 이름이 전달합니다.
 */
export type IconName =
  | 'chevron-right'
  | 'chevron-down'
  | 'chevron-left'
  | 'close'
  | 'search'
  | 'filter'
  | 'copy'
  | 'check'
  | 'warning'
  | 'info'
  | 'error'
  | 'more'
  | 'target'
  | 'download'
  | 'refresh'
  | 'stop'
  | 'play'
  | 'menu'
  | 'external'
  | 'shield'
  | 'sort';

const paths: Record<IconName, React.ReactNode> = {
  'chevron-right': <path d="M6 3.5 10.5 8 6 12.5" />,
  'chevron-down': <path d="M3.5 6 8 10.5 12.5 6" />,
  'chevron-left': <path d="M10 3.5 5.5 8 10 12.5" />,
  close: <path d="m4 4 8 8M12 4l-8 8" />,
  search: (
    <>
      <circle cx="7.2" cy="7.2" r="4.2" />
      <path d="m10.4 10.4 3 3" />
    </>
  ),
  filter: <path d="M2.5 4h11M4.5 8h7M6.5 12h3" />,
  copy: (
    <>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 3.5H3.8a1.3 1.3 0 0 0-1.3 1.3v6.7" />
    </>
  ),
  check: <path d="m3 8.5 3.2 3.2L13 5" />,
  warning: (
    <>
      <path d="M8 2.6 14.5 13.4h-13z" />
      <path d="M8 6.6v3.1M8 11.6v.1" />
    </>
  ),
  info: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M8 7.2v4M8 5v.1" />
    </>
  ),
  error: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="m5.8 5.8 4.4 4.4M10.2 5.8l-4.4 4.4" />
    </>
  ),
  more: (
    <>
      <circle cx="3.5" cy="8" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="8" cy="8" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="12.5" cy="8" r="1.1" fill="currentColor" stroke="none" />
    </>
  ),
  target: (
    <>
      <circle cx="8" cy="8" r="5.2" />
      <circle cx="8" cy="8" r="1.6" />
      <path d="M8 .8v2M8 13.2v2M.8 8h2M13.2 8h2" />
    </>
  ),
  download: <path d="M8 2.5v8M4.8 7.5 8 10.7l3.2-3.2M3 13.2h10" />,
  refresh: (
    <>
      <path d="M13.2 8a5.2 5.2 0 1 1-1.6-3.7" />
      <path d="M13.4 2.6v3.1h-3.1" />
    </>
  ),
  stop: <rect x="4" y="4" width="8" height="8" rx="1.4" />,
  play: <path d="M5.5 3.6 12 8l-6.5 4.4z" />,
  menu: <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />,
  external: (
    <>
      <path d="M9.5 3h3.5v3.5" />
      <path d="M13 3 7.8 8.2" />
      <path d="M12 9.6v2.9a1 1 0 0 1-1 1H4.5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2.9" />
    </>
  ),
  shield: <path d="M8 2 3.2 3.9v3.6c0 3 2 5.5 4.8 6.5 2.8-1 4.8-3.5 4.8-6.5V3.9z" />,
  sort: <path d="M5 3.5v9M2.6 10.1 5 12.5l2.4-2.4M11 12.5v-9M8.6 5.9 11 3.5l2.4 2.4" />,
};

export function Icon({
  name,
  size = 16,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}): React.JSX.Element {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}
