if (!globalThis.CSS) Object.defineProperty(globalThis, 'CSS', { value: {} });
if (!globalThis.CSS.escape)
  globalThis.CSS.escape = (value: string): string =>
    value.replace(/[^a-zA-Z0-9_-]/g, (character) => `\\${character}`);
