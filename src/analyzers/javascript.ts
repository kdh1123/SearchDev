import { createFinding } from '../core/findings';
import type { Finding } from '../types/finding';

const sources = [
  ['location.search', /\blocation\.search\b/],
  ['location.hash', /\blocation\.hash\b/],
  ['document.URL', /\bdocument\.(?:URL|documentURI)\b/],
  ['message event data', /\b(?:event|e)\.data\b/],
  ['localStorage', /\blocalStorage\b/],
  ['sessionStorage', /\bsessionStorage\b/],
] as const;
const sinks = [
  ['innerHTML', /\.innerHTML\s*=/],
  ['outerHTML', /\.outerHTML\s*=/],
  ['insertAdjacentHTML', /\.insertAdjacentHTML\s*\(/],
  ['document.write', /\bdocument\.write(?:ln)?\s*\(/],
  ['eval', /\beval\s*\(/],
  ['new Function', /\bnew\s+Function\s*\(/],
  ['string timer', /\bset(?:Timeout|Interval)\s*\(\s*['"`]/],
  ['dynamic script src', /\.src\s*=/],
] as const;

export function analyzeJavaScript(source: string, file: string, pageUrl: string): Finding[] {
  const foundSources = sources.filter(([, pattern]) => pattern.test(source)).map(([name]) => name);
  const foundSinks = sinks.filter(([, pattern]) => pattern.test(source));
  const findings = foundSinks.map(([sink, pattern]) => {
    const match = pattern.exec(source);
    const position = match?.index ?? 0;
    const line = source.slice(0, position).split('\n').length;
    const excerpt = source
      .slice(Math.max(0, position - 80), position + 160)
      .replace(/\s+/g, ' ')
      .slice(0, 240);
    const correlated = foundSources.length > 0;
    return createFinding({
      ruleId: correlated ? 'javascript.source-sink' : 'javascript.dangerous-sink',
      title: correlated
        ? 'Potential DOM source-to-sink flow'
        : `Potential dangerous JavaScript sink: ${sink}`,
      description: correlated
        ? `This file contains both browser-controlled source candidates (${foundSources.join(', ')}) and the ${sink} sink.`
        : `The ${sink} API can become unsafe if attacker-controlled data reaches it.`,
      whyItMatters: correlated
        ? 'The co-location raises review priority, but this lightweight analysis does not prove data flow or exploitability.'
        : 'Unsafe input handling at this sink could enable script execution or markup injection.',
      category: 'JavaScript',
      severity: correlated ? 'High' : sink === 'eval' || sink === 'new Function' ? 'Medium' : 'Low',
      confidence: 'Potential',
      url: pageUrl,
      origin: new URL(pageUrl).origin,
      sourceFile: file,
      line,
      evidence: {
        summary: correlated
          ? `${foundSources.length} source candidate(s) and ${sink} occur in the same script; no exploit was attempted`
          : `${sink} usage detected; input control is unconfirmed`,
        snippet: excerpt,
      },
      recommendation:
        'Trace the value to its origin, validate by context, and replace string/HTML execution with safe DOM or typed APIs.',
      references: [
        'https://owasp.org/www-community/attacks/DOM_Based_XSS',
        'https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP',
      ],
    });
  });
  const sourceMap = /sourceMappingURL\s*=\s*([^\s*]+)/.exec(source);
  if (sourceMap)
    findings.push(
      createFinding({
        ruleId: 'javascript.source-map',
        title: 'Source map reference exposed',
        description: 'A JavaScript resource advertises a source map.',
        whyItMatters:
          'Source maps can reveal original source, internal paths, and comments; their presence alone is not a vulnerability.',
        category: 'JavaScript',
        severity: 'Info',
        confidence: 'Confirmed',
        url: pageUrl,
        origin: new URL(pageUrl).origin,
        sourceFile: file,
        evidence: { summary: `sourceMappingURL references ${sourceMap[1].slice(0, 160)}` },
        recommendation:
          'Review the referenced map for sensitive source or paths; restrict production maps if they are not intended to be public.',
        references: ['https://developer.chrome.com/docs/devtools/javascript/source-maps'],
      }),
    );
  if (/\.postMessage\s*\([^,]+,\s*['"]\*['"]\s*\)/.test(source))
    findings.push(
      createFinding({
        ruleId: 'javascript.postmessage-wildcard',
        title: 'Potential wildcard postMessage target',
        description: 'A script appears to send a message using targetOrigin "*".',
        whyItMatters:
          'Sensitive message data may be delivered to an unintended document after navigation or embedding.',
        category: 'JavaScript',
        severity: 'Medium',
        confidence: 'Potential',
        url: pageUrl,
        origin: new URL(pageUrl).origin,
        sourceFile: file,
        evidence: {
          summary: 'postMessage call with wildcard target detected; message sensitivity is unknown',
        },
        recommendation:
          'Use the exact expected target origin and validate origin/source on message receivers.',
        references: ['https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage'],
      }),
    );
  return findings;
}
