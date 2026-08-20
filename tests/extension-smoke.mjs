import { chromium } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const extensionPath = resolve('dist');
const profilePath = await mkdtemp(`${tmpdir()}/searchdev-profile-`);
let context;

/** 확장 리소스가 실제 웹페이지 출처에서 읽히는지 확인하려면 http 출처가 필요합니다. */
const server = createServer((_request, response) => {
  response.writeHead(200, { 'content-type': 'text/html' });
  response.end('<!doctype html><title>smoke</title><h1>smoke</h1>');
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const pageOrigin = `http://127.0.0.1:${server.address().port}`;

try {
  context = await chromium.launchPersistentContext(profilePath, {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  });
  let worker = context
    .serviceWorkers()
    .find((candidate) => candidate.url().startsWith('chrome-extension://'));
  worker ??= await context.waitForEvent('serviceworker', {
    predicate: (candidate) => candidate.url().startsWith('chrome-extension://'),
    timeout: 10_000,
  });
  const extensionId = new URL(worker.url()).host;
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  const heading = await page.locator('h1').textContent();
  if (heading !== 'SearchDev') throw new Error(`Unexpected popup heading: ${heading}`);
  await page.goto(`chrome-extension://${extensionId}/results.html`);
  const resultsHeading = await page.locator('h1').textContent();
  if (resultsHeading !== 'SearchDev 검사 결과')
    throw new Error(`Unexpected results heading: ${resultsHeading}`);

  // 자바스크립트 AST 분석 Worker는 웹페이지 문맥에서 확장 리소스를 읽어와 실행합니다.
  // 매니페스트의 web_accessible_resources 설정이 잘못되면 이 경로가 조용히 실패합니다.
  const workerUrl = await worker.evaluate(() =>
    chrome.runtime.getURL('assets/javascript-worker.js'),
  );
  if (workerUrl === `chrome-extension://${extensionId}/assets/javascript-worker.js`)
    throw new Error('Worker resource is served from a static URL; use_dynamic_url is not active');
  await page.goto(pageOrigin);
  const workerFetch = await page.evaluate(async (url) => {
    try {
      const response = await fetch(url);
      return { ok: response.ok, length: (await response.text()).length };
    } catch (error) {
      return { ok: false, error: String(error) };
    }
  }, workerUrl);
  if (!workerFetch.ok || !workerFetch.length)
    throw new Error(`Worker resource is not readable from a page: ${JSON.stringify(workerFetch)}`);

  console.log(
    `Loaded MV3 extension ${extensionId}; service worker, popup, results page, and web-accessible analyzer worker (${workerFetch.length} bytes, dynamic URL): OK`,
  );
} finally {
  await context?.close();
  await new Promise((done) => server.close(done));
  await rm(profilePath, { recursive: true, force: true });
}
