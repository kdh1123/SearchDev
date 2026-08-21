// React가 act() 안에서 상태 갱신을 동기적으로 처리하도록 알려 줍니다.
(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

if (!globalThis.CSS) Object.defineProperty(globalThis, 'CSS', { value: {} });
if (!globalThis.CSS.escape)
  globalThis.CSS.escape = (value: string): string =>
    value.replace(/[^a-zA-Z0-9_-]/g, (character) => `\\${character}`);
