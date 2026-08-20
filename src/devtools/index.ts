import type { NetworkRecord } from '../types/finding';
import { redactHeaders, redactUrl } from '../utils/redact';

const tabId = chrome.devtools.inspectedWindow.tabId;

chrome.devtools.panels.create('SearchDev', '', 'panel.html');

function headers(items: Array<{ name: string; value: string }>): Record<string, string> {
  return Object.fromEntries(
    items
      .slice(0, 200)
      .map((item) => [item.name.toLowerCase().slice(0, 200), item.value.slice(0, 10_000)]),
  );
}

chrome.devtools.network.onRequestFinished.addListener((entry) => {
  const startedAt = Date.parse(entry.startedDateTime);
  const requestHeaders = redactHeaders(headers(entry.request.headers));
  const responseHeaders = redactHeaders(headers(entry.response.headers));
  const record: NetworkRecord = {
    requestId: `${startedAt}:${entry.request.method}:${redactUrl(entry.request.url)}`,
    url: redactUrl(entry.request.url).slice(0, 10_000),
    method: entry.request.method,
    status: entry.response.status,
    statusText: entry.response.statusText,
    mimeType: entry.response.content.mimeType ?? '',
    startedAt: Number.isFinite(startedAt) ? startedAt : Date.now(),
    duration: entry.time,
    transferSize: Math.max(0, entry.response._transferSize ?? entry.response.bodySize ?? 0),
    resourceSize: Math.max(0, entry.response.content.size ?? 0),
    protocol: entry.response.httpVersion,
    fromCache: Reflect.get(entry.response, '_fromCache') === true,
    requestHeaders,
    responseHeaders,
    redirectUrl: entry.response.redirectURL ? redactUrl(entry.response.redirectURL) : undefined,
  };
  void chrome.runtime.sendMessage({ type: 'NETWORK_RECORD', tabId, record, source: 'devtools' });
});
