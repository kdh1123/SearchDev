import { afterEach, describe, expect, it, vi } from 'vitest';
import { crawlSameOrigin, previewSameOriginLinks } from '../src/crawler/sameOriginCrawler';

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
    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ method: 'GET', redirect: 'manual' }),
    );
    expect(
      fetchMock.mock.calls.map(([url]) => String(url)).some((url) => url.includes('delete')),
    ).toBe(false);
  });

  it('previews included and excluded links without making requests', () => {
    document.body.innerHTML = `
      <a href="/about">소개</a>
      <a href="/account/탈퇴">회원 탈퇴</a>
      <a href="https://other.test/path">외부</a>
    `;
    const preview = previewSameOriginLinks(document, 'https://example.test/', 30);
    expect(preview.included).toContain('https://example.test/about');
    expect(preview.excluded).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: '삭제·결제 등 상태 변경 가능성' }),
        expect.objectContaining({ reason: '현재 사이트 범위 밖' }),
      ]),
    );
  });
});
