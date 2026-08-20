import { createFinding, type FindingInput } from '../core/findings';
import type { Finding } from '../types/finding';
import { redactUrl } from '../utils/redact';
import { defaultRuleSettings } from '../core/settings';
import type { RuleSettings } from '../types/finding';

/**
 * 같은 규칙이 한 화면에서 수백 건 발생하면 목록을 읽기 어렵고 메시지 크기 제한에도 걸립니다.
 * 규칙당 개별 항목은 이 개수까지만 만들고 나머지는 요약 항목 한 건으로 합칩니다.
 */
export const maxFindingsPerRule = 20;

function selectorFor(element: Element): string {
  if (element.id) return `#${CSS.escape(element.id)}`;
  const parts: string[] = [];
  let current: Element | null = element;
  while (current && parts.length < 5) {
    let part = current.tagName.toLowerCase();
    const parent: Element | null = current.parentElement;
    if (parent) {
      const peers = [...parent.children].filter((child) => child.tagName === current?.tagName);
      if (peers.length > 1) part += `:nth-of-type(${peers.indexOf(current) + 1})`;
    }
    parts.unshift(part);
    current = parent;
  }
  return parts.join(' > ');
}

function snippet(element: Element): string {
  const clone = element.cloneNode(false) as Element;
  for (const attribute of [...clone.attributes]) {
    if (/value|token|secret|password|authorization/i.test(attribute.name))
      clone.setAttribute(attribute.name, '<redacted>');
  }
  return clone.outerHTML.slice(0, 300);
}

function base(
  element: Element,
  url: string,
): Pick<FindingInput, 'url' | 'origin' | 'selector' | 'evidence'> {
  return {
    url,
    origin: new URL(url).origin,
    selector: selectorFor(element),
    evidence: {
      summary: `${element.tagName.toLowerCase()} matched this rule`,
      snippet: snippet(element),
    },
  };
}

function item(
  element: Element,
  url: string,
  data: Omit<FindingInput, 'url' | 'origin' | 'selector' | 'evidence'> & { summary: string },
): Finding {
  const { summary, ...rest } = data;
  const common = base(element, url);
  return createFinding({ ...rest, ...common, evidence: { ...common.evidence, summary } });
}

interface Collector {
  add(ruleId: string, build: () => Finding): void;
  collect(): Finding[];
}

/**
 * 규칙별 상한을 적용하면서, 상한을 넘긴 규칙은 전체 건수를 알려 주는 요약 항목을 덧붙입니다.
 * 상한을 넘은 요소는 Finding 객체를 만들지 않으므로 큰 화면에서도 비용이 늘지 않습니다.
 */
function createCollector(url: string, limit = maxFindingsPerRule): Collector {
  const findings: Finding[] = [];
  const totals = new Map<string, number>();
  const samples = new Map<string, Finding>();
  return {
    add(ruleId, build) {
      const seen = totals.get(ruleId) ?? 0;
      totals.set(ruleId, seen + 1);
      if (seen >= limit) return;
      const finding = build();
      findings.push(finding);
      if (!samples.has(ruleId)) samples.set(ruleId, finding);
    },
    collect() {
      for (const [ruleId, total] of totals) {
        const sample = samples.get(ruleId);
        if (total <= limit || !sample) continue;
        findings.push(
          createFinding({
            ruleId,
            title: sample.title,
            description: sample.description,
            whyItMatters: sample.whyItMatters,
            category: sample.category,
            severity: 'Info',
            confidence: sample.confidence,
            url,
            origin: sample.origin,
            evidence: {
              summary: `같은 유형을 이 화면에서 모두 ${total}건 확인했습니다. 목록에는 상위 ${limit}건만 개별 표시하고 나머지 ${total - limit}건은 이 항목으로 묶었습니다.`,
              metadata: { aggregated: true, totalOccurrences: total, shownIndividually: limit },
            },
            recommendation: sample.recommendation,
            references: sample.references,
          }),
        );
      }
      return findings;
    },
  };
}

const refs = [
  'https://owasp.org/www-project-web-security-testing-guide/',
  'https://www.w3.org/WAI/WCAG22/quickref/',
];

function attributeUrl(element: Element, name: string, base: string): URL | null {
  const raw = element.getAttribute(name);
  if (raw === null) return null;
  try {
    return new URL(raw, base);
  } catch {
    /* 잘못된 주소는 브라우저와 통신 진단이 처리합니다. */
    return null;
  }
}

export function analyzeDom(
  root: Document | ShadowRoot,
  url: string,
  settings: RuleSettings = defaultRuleSettings,
): Finding[] {
  return analyzeDomElements(root, [...root.querySelectorAll('*')], url, settings);
}

/**
 * 화면 전체를 한 번만 순회하면서 모든 규칙을 평가합니다.
 * 이전 구현은 규칙마다 querySelectorAll을 반복 호출해 큰 화면에서 같은 트리를 열 번 넘게 훑었습니다.
 */
export function analyzeDomElements(
  root: Document | ShadowRoot,
  elements: Element[],
  url: string,
  settings: RuleSettings = defaultRuleSettings,
): Finding[] {
  const collector = createCollector(url);
  const pageUrl = new URL(url);
  const isHttps = pageUrl.protocol === 'https:';
  const ids = new Map<string, { count: number; second?: Element }>();
  const depths = new Map<Element, number>();
  let maxDepth = 0;
  let previousHeading = 0;

  for (const element of elements) {
    const parent = element.parentElement;
    const depth = (parent ? (depths.get(parent) ?? 0) : 0) + 1;
    depths.set(element, depth);
    if (depth > maxDepth) maxDepth = depth;

    const id = element.id;
    if (id) {
      const entry = ids.get(id) ?? { count: 0 };
      entry.count += 1;
      if (entry.count === 2) entry.second = element;
      ids.set(id, entry);
    }

    for (const name of element.getAttributeNames()) {
      if (!/^on/i.test(name)) continue;
      collector.add('security.inline-handler', () =>
        item(element, url, {
          ruleId: 'security.inline-handler',
          title: 'Inline event handler',
          description: 'Executable JavaScript is stored in an HTML attribute.',
          whyItMatters:
            'Inline handlers make a strict CSP harder and can amplify markup injection.',
          category: 'Security',
          severity: 'Low',
          confidence: 'Potential',
          recommendation: 'Move the handler to addEventListener and adopt a nonce/hash-based CSP.',
          references: refs,
          summary: `${name} inline handler detected`,
        }),
      );
    }

    const tag = element.tagName.toLowerCase();
    if (tag === 'img') {
      const image = element as HTMLImageElement;
      if (!element.hasAttribute('alt'))
        collector.add('a11y.image-alt', () =>
          item(element, url, {
            ruleId: 'a11y.image-alt',
            title: 'Image has no alt attribute',
            description: 'The image does not expose a text alternative.',
            whyItMatters: 'Screen readers cannot determine the image purpose.',
            category: 'Accessibility',
            severity: 'Low',
            confidence: 'Confirmed',
            recommendation: 'Add meaningful alt text, or alt="" when the image is decorative.',
            references: refs,
            summary: 'img is missing an alt attribute',
          }),
        );
      if (image.complete && image.naturalWidth === 0 && image.currentSrc)
        collector.add('dom.broken-image', () =>
          item(element, url, {
            ruleId: 'dom.broken-image',
            title: 'Broken image',
            description: 'The browser could not decode or load this image.',
            whyItMatters:
              'Broken visual content degrades usability and may indicate a bad deployment path.',
            category: 'DOM',
            severity: 'Medium',
            confidence: 'Confirmed',
            recommendation: 'Verify the image URL, response status, and content type.',
            references: refs,
            summary: `Image failed to load: ${redactUrl(image.currentSrc)}`,
          }),
        );
    } else if (tag === 'a') {
      const href = element.getAttribute('href');
      if (href === '' || href === '#')
        collector.add('dom.empty-href', () =>
          item(element, url, {
            ruleId: 'dom.empty-href',
            title: 'Link has an empty destination',
            description: 'The anchor does not navigate to a meaningful target.',
            whyItMatters:
              'Keyboard and assistive-technology users may encounter confusing navigation.',
            category: 'Accessibility',
            severity: 'Low',
            confidence: 'Confirmed',
            recommendation: 'Use a button for actions, or provide a valid link destination.',
            references: refs,
            summary: `href is ${JSON.stringify(href)}`,
          }),
        );
      if (href && /^javascript:/i.test(href.trim()))
        collector.add('security.javascript-url', () =>
          item(element, url, {
            ruleId: 'security.javascript-url',
            title: 'Dangerous JavaScript URL scheme',
            description: 'A link executes JavaScript from its href.',
            whyItMatters:
              'JavaScript URLs mix code and navigation and can become an injection sink.',
            category: 'Security',
            severity: 'Medium',
            confidence: 'Likely',
            recommendation:
              'Use an event listener and validate any data that influences navigation.',
            references: refs,
            summary: 'javascript: URL detected; exploitability was not tested',
          }),
        );
      if (element.getAttribute('target') === '_blank') {
        const rel = new Set((element.getAttribute('rel') ?? '').toLowerCase().split(/\s+/));
        if (!rel.has('noopener'))
          collector.add('security.blank-opener', () =>
            item(element, url, {
              ruleId: 'security.blank-opener',
              title: 'New-tab link does not explicitly isolate opener',
              description: 'A target="_blank" link omits rel="noopener".',
              whyItMatters:
                'Modern browsers usually imply noopener, but an explicit policy is safer across embedded and legacy contexts.',
              category: 'Security',
              severity: 'Low',
              confidence: 'Potential',
              recommendation: 'Add rel="noopener noreferrer" when referrer data is unnecessary.',
              references: refs,
              summary: 'target="_blank" without explicit noopener',
            }),
          );
      }
    } else if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      if (tag === 'input' && element.getAttribute('type')?.toLowerCase() === 'hidden') continue;
      const controlId = element.getAttribute('id');
      const named =
        element.getAttribute('aria-label') ||
        element.getAttribute('aria-labelledby') ||
        (controlId && root.querySelector(`label[for="${CSS.escape(controlId)}"]`)) ||
        element.closest('label');
      if (!named)
        collector.add('a11y.input-label', () =>
          item(element, url, {
            ruleId: 'a11y.input-label',
            title: 'Form control has no associated label',
            description: 'No label or accessible-name attribute was found.',
            whyItMatters: 'Users of assistive technology may not know what input is expected.',
            category: 'Accessibility',
            severity: 'Medium',
            confidence: 'Likely',
            recommendation:
              'Associate a visible label with for/id or add an appropriate accessible name.',
            references: refs,
            summary: 'No label, aria-label, or aria-labelledby was found',
          }),
        );
    } else if (tag === 'button') {
      const name =
        element.textContent?.trim() ||
        element.getAttribute('aria-label') ||
        element.getAttribute('aria-labelledby') ||
        element.getAttribute('title');
      if (!name)
        collector.add('a11y.button-name', () =>
          item(element, url, {
            ruleId: 'a11y.button-name',
            title: 'Button has no accessible name',
            description: 'The button has no text or naming attribute.',
            whyItMatters: 'Assistive technologies announce an unlabeled control.',
            category: 'Accessibility',
            severity: 'Medium',
            confidence: 'Likely',
            recommendation: 'Provide visible text or an accurate aria-label.',
            references: refs,
            summary: 'Button accessible name is empty',
          }),
        );
    } else if (tag === 'iframe') {
      if (!element.getAttribute('title'))
        collector.add('a11y.iframe-title', () =>
          item(element, url, {
            ruleId: 'a11y.iframe-title',
            title: 'Iframe has no title',
            description: 'The embedded frame is not named.',
            whyItMatters: 'Screen-reader users cannot identify the frame purpose.',
            category: 'Accessibility',
            severity: 'Low',
            confidence: 'Confirmed',
            recommendation: 'Add a concise title attribute.',
            references: refs,
            summary: 'iframe title is absent',
          }),
        );
      if (!element.hasAttribute('sandbox'))
        collector.add('security.iframe-sandbox', () =>
          item(element, url, {
            ruleId: 'security.iframe-sandbox',
            title: 'Iframe is not sandboxed',
            description: 'An iframe is embedded without a sandbox policy.',
            whyItMatters: 'Untrusted framed content may receive more capabilities than intended.',
            category: 'Security',
            severity: 'Low',
            confidence: 'Potential',
            recommendation:
              'If the framed content is not fully trusted, add a least-privilege sandbox policy.',
            references: refs,
            summary: 'iframe lacks sandbox; trust boundary is unknown',
          }),
        );
    } else if (/^h[1-6]$/.test(tag)) {
      const level = Number(tag.slice(1));
      if (previousHeading && level > previousHeading + 1) {
        const from = previousHeading;
        collector.add('a11y.heading-order', () =>
          item(element, url, {
            ruleId: 'a11y.heading-order',
            title: 'Heading level is skipped',
            description: 'The heading hierarchy jumps by more than one level.',
            whyItMatters:
              'A logical hierarchy helps screen-reader users navigate and understand the page.',
            category: 'Accessibility',
            severity: 'Low',
            confidence: 'Likely',
            recommendation:
              'Use heading levels to represent structure without skipping intermediate levels.',
            references: refs,
            summary: `Heading jumps from h${from} to h${level}`,
          }),
        );
      }
      previousHeading = level;
    } else if (tag === 'form') {
      const action = attributeUrl(element, 'action', url) ?? pageUrl;
      if (isHttps && action.protocol === 'http:')
        collector.add('security.insecure-form-action', () =>
          item(element, url, {
            ruleId: 'security.insecure-form-action',
            title: 'Secure page submits to HTTP',
            description: 'The form action downgrades from HTTPS to HTTP.',
            whyItMatters: 'Submitted data can be intercepted or modified.',
            category: 'Security',
            severity: 'High',
            confidence: 'Confirmed',
            recommendation: 'Submit the form to an HTTPS endpoint.',
            references: refs,
            summary: `Form action uses HTTP: ${redactUrl(action.toString())}`,
          }),
        );
    }

    const isExternalScript = tag === 'script' && element.hasAttribute('src');
    const isExternalStyle =
      tag === 'link' &&
      element.getAttribute('rel')?.toLowerCase().includes('stylesheet') === true &&
      element.hasAttribute('href');
    if (isExternalScript || isExternalStyle) {
      const resourceUrl = attributeUrl(element, isExternalScript ? 'src' : 'href', url);
      if (
        resourceUrl &&
        resourceUrl.origin !== pageUrl.origin &&
        !element.hasAttribute('integrity')
      )
        collector.add('security.external-resource-sri', () =>
          item(element, url, {
            ruleId: 'security.external-resource-sri',
            title: 'Cross-origin resource has no integrity metadata',
            description:
              'An external script or stylesheet is loaded without Subresource Integrity.',
            whyItMatters:
              'If the third-party host or delivery path is compromised, modified code or CSS may be accepted.',
            category: 'Security',
            severity: isExternalScript ? 'Medium' : 'Low',
            confidence: 'Potential',
            recommendation:
              'For versioned third-party assets, add a valid integrity hash and compatible crossorigin attribute; use trusted self-hosting when appropriate.',
            references: [
              'https://developer.mozilla.org/en-US/docs/Web/Security/Subresource_Integrity',
            ],
            summary: `Cross-origin ${tag} from ${resourceUrl.origin} lacks integrity`,
          }),
        );
    }
  }

  for (const [id, entry] of ids) {
    if (entry.count < 2 || !entry.second) continue;
    const element = entry.second;
    const total = entry.count;
    collector.add('dom.duplicate-id', () =>
      item(element, url, {
        ruleId: 'dom.duplicate-id',
        title: 'Duplicate element id',
        description: 'An id is used by more than one element.',
        whyItMatters: 'Duplicate ids make label, fragment, and DOM API behavior ambiguous.',
        category: 'DOM',
        severity: 'Medium',
        confidence: 'Confirmed',
        recommendation: `Assign a unique id instead of "${id}".`,
        references: refs,
        summary: `${total} elements use id "${id}"`,
      }),
    );
  }

  const rootElement = 'host' in root ? root.host : root.body;
  if (rootElement) {
    const nodeCount = elements.length;
    if (nodeCount > settings.maxDomNodes)
      collector.add('performance.dom-size', () =>
        item(rootElement, url, {
          ruleId: 'performance.dom-size',
          title: 'Large DOM',
          description: 'The document contains a high number of elements.',
          whyItMatters: 'Large DOMs increase style, layout, and memory costs.',
          category: 'Performance',
          severity: nodeCount > settings.maxDomNodes * 2 ? 'Medium' : 'Low',
          confidence: 'Likely',
          recommendation: 'Render only visible/needed content and virtualize long collections.',
          references: refs,
          summary: `${nodeCount} DOM elements detected`,
        }),
      );
    if (maxDepth > settings.maxDomDepth)
      collector.add('performance.dom-depth', () =>
        item(rootElement, url, {
          ruleId: 'performance.dom-depth',
          title: 'Deep DOM nesting',
          description: 'The document contains a deeply nested element path.',
          whyItMatters:
            'Deep trees complicate maintenance and can increase selector, layout, and rendering work.',
          category: 'Performance',
          severity: maxDepth > settings.maxDomDepth * 2 ? 'Medium' : 'Low',
          confidence: 'Likely',
          recommendation: 'Flatten unnecessary wrapper elements and component nesting.',
          references: refs,
          summary: `Maximum observed DOM depth: ${maxDepth}`,
        }),
      );
  }

  return collector.collect();
}

export interface DeepDomAnalysis {
  findings: Finding[];
  sameOriginFrames: number;
  shadowRoots: number;
  inspectedNodes: number;
  warnings: string[];
}

export function analyzeDomDeep(
  rootDocument: Document,
  url: string,
  settings: RuleSettings = defaultRuleSettings,
): DeepDomAnalysis {
  const startedAt = performance.now();
  const queue: Array<Document | ShadowRoot> = [rootDocument];
  const visited = new Set<Document | ShadowRoot>();
  const findings: Finding[] = [];
  const warnings: string[] = [];
  let sameOriginFrames = 0;
  let shadowRoots = 0;
  let inspectedNodes = 0;
  while (queue.length) {
    if (performance.now() - startedAt > settings.domTimeBudgetMs) {
      warnings.push(
        `화면 구조 확인이 ${settings.domTimeBudgetMs}ms 시간 한도에 도달해 안전하게 중단되었습니다. 검사 설정에서 "정밀 검사"를 선택하면 더 넓게 확인합니다.`,
      );
      break;
    }
    const root = queue.shift();
    if (!root || visited.has(root)) continue;
    visited.add(root);
    const elements = [...root.querySelectorAll('*')];
    inspectedNodes += elements.length;
    // 동일 출처 iframe은 자신의 주소로 기록해야 결과 위치가 정확합니다.
    const rootUrl = 'host' in root ? url : (root.location?.href ?? url);
    findings.push(...analyzeDomElements(root, elements, rootUrl, settings));
    for (const element of elements) {
      const shadow = element.shadowRoot;
      if (shadow && shadowRoots < settings.maxShadowRoots) {
        shadowRoots += 1;
        queue.push(shadow);
      }
      if (
        element.tagName === 'IFRAME' &&
        sameOriginFrames < settings.maxSameOriginFrames &&
        'contentDocument' in element
      ) {
        try {
          const child = (element as HTMLIFrameElement).contentDocument;
          if (child?.location.origin === location.origin) {
            sameOriginFrames += 1;
            queue.push(child);
          }
        } catch {
          // 다른 출처 iframe은 브라우저 보안 경계 때문에 읽지 않습니다.
        }
      }
    }
  }
  if (shadowRoots >= settings.maxShadowRoots && settings.maxShadowRoots > 0)
    warnings.push(`웹 구성요소(섀도우 DOM) 확인 한도 ${settings.maxShadowRoots}개에 도달했습니다.`);
  if (sameOriginFrames >= settings.maxSameOriginFrames && settings.maxSameOriginFrames > 0)
    warnings.push(
      `같은 사이트 삽입 화면(iframe) 확인 한도 ${settings.maxSameOriginFrames}개에 도달했습니다.`,
    );
  return { findings, sameOriginFrames, shadowRoots, inspectedNodes, warnings };
}
