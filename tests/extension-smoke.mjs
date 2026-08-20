import { chromium } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

const extensionPath = resolve('dist');
const profilePath = await mkdtemp(`${tmpdir()}/searchdev-profile-`);
let context;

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
  console.log(`Loaded MV3 extension ${extensionId}; service worker, popup, and results page: OK`);
} finally {
  await context?.close();
  await rm(profilePath, { recursive: true, force: true });
}
