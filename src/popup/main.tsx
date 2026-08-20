import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { ScanState } from '../types/finding';
import type { RuntimeResponse, TabContext } from '../types/messages';
import { originPattern } from '../messaging/validation';
import '../ui/base.css';
import './popup.css';

function Popup(): React.JSX.Element {
  const [context, setContext] = useState<TabContext>();
  const [state, setState] = useState<ScanState>();
  const [message, setMessage] = useState('');
  const refresh = async (): Promise<void> => {
    const response = (await chrome.runtime.sendMessage({
      type: 'GET_TAB_CONTEXT',
    })) as RuntimeResponse;
    if (response.ok && response.context) {
      setContext(response.context);
      if (response.context.tabId !== undefined) {
        const current = (await chrome.runtime.sendMessage({
          type: 'GET_STATE',
          tabId: response.context.tabId,
        })) as RuntimeResponse;
        if (current.ok) setState(current.state);
      }
    }
  };
  useEffect(() => {
    void refresh();
  }, []);
  const allow = async (): Promise<void> => {
    if (!context) return;
    const pattern = originPattern(context.url);
    if (!pattern) return;
    const granted = await chrome.permissions.request({ origins: [pattern] });
    setMessage(granted ? 'Site access granted.' : 'Permission was not granted.');
    await refresh();
  };
  const scan = async (): Promise<void> => {
    if (!context?.tabId) return;
    const response = (await chrome.runtime.sendMessage({
      type: 'START_SCAN',
      tabId: context.tabId,
      url: context.url,
    })) as RuntimeResponse;
    setMessage(
      response.ok ? 'Scan started. Open DevTools for full network results.' : response.error,
    );
    await refresh();
  };
  const stop = async (): Promise<void> => {
    if (!context?.tabId) return;
    await chrome.runtime.sendMessage({ type: 'STOP_SCAN', tabId: context.tabId });
    await refresh();
  };
  return (
    <main className="popup">
      <header>
        <div className="logo">SD</div>
        <div>
          <h1>SearchDev</h1>
          <span className={`status ${state?.phase ?? 'Stopped'}`}>{state?.phase ?? 'Ready'}</span>
        </div>
      </header>
      <section className="site card">
        <strong>{context?.title ?? 'Loading current tab…'}</strong>
        <span className="mono muted">{context?.origin || 'Unsupported Chrome page'}</span>
        <span>
          {context?.supported
            ? context.permissionGranted
              ? 'Site access allowed'
              : 'Site access required'
            : 'This page cannot be scanned'}
        </span>
      </section>
      <div className="actions">
        {!context?.permissionGranted && (
          <button className="primary" disabled={!context?.supported} onClick={() => void allow()}>
            Allow this site
          </button>
        )}
        <button
          className="primary"
          disabled={!context?.permissionGranted}
          onClick={() => void scan()}
        >
          Quick Scan
        </button>
        <button disabled={!state || state.phase === 'Stopped'} onClick={() => void stop()}>
          Stop Scan
        </button>
        <button onClick={() => setMessage('Press F12 (or ⌥⌘I), then select the SearchDev panel.')}>
          Open SearchDev
        </button>
      </div>
      {state && (
        <footer>
          {state.findings.length} findings · {state.metrics.httpRequests} requests
        </footer>
      )}
      {message && <p className="notice">{message}</p>}
    </main>
  );
}
createRoot(document.getElementById('root')!).render(<Popup />);
