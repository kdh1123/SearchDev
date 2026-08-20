import { afterEach, describe, expect, it, vi } from 'vitest';
import { crawlSameOrigin } from '../src/crawler/sameOriginCrawler';

describe('same-origin crawler', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('stays in origin and excludes state-changing routes', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      const html = url.endsWith('/next')
        ? '<img>'
        : '<a href="/next">Next</a><a href="/account/delete">Delete</a><a href="https://other.test">Other</a>';
      return new Response(html, { status: 200, headers: { 'content-type': 'text/html' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await crawlSameOrigin('https://example.test/', {
      maxPages: 30,
      maxDepth: 2,
      delayMs: 0,
      signal: new AbortController().signal,
    });
    expect(result.pagesScanned).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(
      fetchMock.mock.calls.map(([url]) => String(url)).some((url) => url.includes('delete')),
    ).toBe(false);
  });
});
