import React, { useEffect, useId, useRef, useState } from 'react';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';

export interface MenuItem {
  id: string;
  label: string;
  description?: string;
  disabled?: boolean;
  disabledReason?: string;
  tone?: 'default' | 'danger';
  run: () => void;
}

/**
 * 좁은 화면에서 도구 모음이 넘치지 않도록 부가 작업을 담는 "더보기" 메뉴입니다.
 * 위·아래 화살표, Home/End, Escape, 바깥 클릭을 모두 처리합니다.
 */
export function OverflowMenu({
  label = '더보기',
  icon = 'more',
  items,
}: {
  label?: string;
  /** 좁은 화면에서는 글자가 숨겨지므로 메뉴마다 구분되는 아이콘을 씁니다. */
  icon?: IconName;
  items: MenuItem[];
}): React.JSX.Element | null {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    itemRefs.current[activeIndex]?.focus();
  }, [open, activeIndex]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  if (!items.length) return null;

  const move = (delta: number): void =>
    setActiveIndex((current) => (current + delta + items.length) % items.length);

  return (
    <div className="sd-menu" ref={rootRef}>
      <Button
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          setActiveIndex(0);
          setOpen((value) => !value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setActiveIndex(0);
            setOpen(true);
          }
        }}
      >
        <Icon name={icon} />
        <span className="sd-menu-label">{label}</span>
      </Button>
      {open && (
        <div
          className="sd-menu-list card"
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              setOpen(false);
            } else if (event.key === 'ArrowDown') {
              event.preventDefault();
              move(1);
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              move(-1);
            } else if (event.key === 'Home') {
              event.preventDefault();
              setActiveIndex(0);
            } else if (event.key === 'End') {
              event.preventDefault();
              setActiveIndex(items.length - 1);
            } else if (event.key === 'Tab') {
              setOpen(false);
            }
          }}
        >
          {items.map((item, index) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              ref={(element) => {
                itemRefs.current[index] = element;
              }}
              tabIndex={index === activeIndex ? 0 : -1}
              className={item.tone === 'danger' ? 'danger' : undefined}
              disabled={item.disabled}
              title={item.disabled ? item.disabledReason : undefined}
              onClick={() => {
                setOpen(false);
                item.run();
              }}
            >
              <span>{item.label}</span>
              {(item.description || (item.disabled && item.disabledReason)) && (
                <small>
                  {item.disabled ? (item.disabledReason ?? item.description) : item.description}
                </small>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
