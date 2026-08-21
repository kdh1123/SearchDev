import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

/**
 * 아주 작은 렌더링 도우미.
 * 새 의존성을 추가하지 않기 위해 react-dom과 jsdom만으로 구성했습니다.
 */
export interface RenderResult {
  container: HTMLElement;
  root: Root;
  rerender: (element: React.ReactElement) => void;
  unmount: () => void;
  /** 텍스트로 요소를 찾습니다. 정확히 일치하지 않아도 포함되면 반환합니다. */
  findByText: (text: string) => HTMLElement | undefined;
  /** 접근 가능한 이름(aria-label, title, 텍스트)으로 버튼을 찾습니다. */
  findButton: (name: string) => HTMLButtonElement | undefined;
  click: (element: Element | undefined | null) => void;
  all: <T extends Element = HTMLElement>(selector: string) => T[];
}

export function render(element: React.ReactElement): RenderResult {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  act(() => {
    root.render(element);
  });
  const all = <T extends Element = HTMLElement>(selector: string): T[] => [
    ...container.querySelectorAll<T>(selector),
  ];
  return {
    container,
    root,
    all,
    rerender: (next) =>
      act(() => {
        root.render(next);
      }),
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
    findByText: (text) =>
      all<HTMLElement>('*').find(
        (node) => node.children.length === 0 && (node.textContent ?? '').includes(text),
      ),
    findButton: (name) => {
      const buttons = all<HTMLButtonElement>('button');
      const labels = (button: HTMLButtonElement): string[] =>
        [button.getAttribute('aria-label'), button.getAttribute('title'), button.textContent]
          .filter((label): label is string => Boolean(label))
          .map((label) => label.trim());
      // "저장"이 "현재 필터 저장"에도 들어 있으므로 정확히 일치하는 버튼을 먼저 찾습니다.
      return (
        buttons.find((button) => labels(button).includes(name)) ??
        buttons.find((button) => labels(button).some((label) => label.includes(name)))
      );
    },
    click: (target) => {
      if (!target) throw new Error('클릭할 요소를 찾지 못했습니다.');
      act(() => {
        target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      });
    },
  };
}

/** 입력 값을 바꾸고 React onChange를 발생시킵니다. */
export function setValue(input: HTMLInputElement | HTMLSelectElement, value: string): void {
  const prototype =
    input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
