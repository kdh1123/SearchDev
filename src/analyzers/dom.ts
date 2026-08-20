import { createFinding, type FindingInput } from '../core/findings';
import type { Finding } from '../types/finding';
import { redactUrl } from '../utils/redact';
import { defaultRuleSettings } from '../core/settings';
import type { RuleSettings } from '../types/finding';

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

const refs = [
  'https://owasp.org/www-project-web-security-testing-guide/',
  'https://www.w3.org/WAI/WCAG22/quickref/',
];

export function analyzeDom(
  document: Document | ShadowRoot,
  url: string,
  settings: RuleSettings = defaultRuleSettings,
): Finding[] {
  const findings: Finding[] = [];
  const ids = new Map<string, Element[]>();
  for (const element of document.querySelectorAll('[id]')) {
    const id = element.id;
    if (id) ids.set(id, [...(ids.get(id) ?? []), element]);
  }
  for (const [id, elements] of ids) {
    if (elements.length < 2) continue;
    findings.push(
      item(elements[1], url, {
        ruleId: 'dom.duplicate-id',
        title: 'Duplicate element id',
        description: 'An id is used by more than one element.',
        whyItMatters: 'Duplicate ids make label, fragment, and DOM API behavior ambiguous.',
        category: 'DOM',
        severity: 'Medium',
        confidence: 'Confirmed',
        recommendation: `Assign a unique id instead of "${id}".`,
        references: refs,
        summary: `${elements.length} elements use id "${id}"`,
      }),
    );
  }

  for (const image of document.querySelectorAll('img')) {
    if (!image.hasAttribute('alt'))
      findings.push(
        item(image, url, {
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
      findings.push(
        item(image, url, {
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
  }

  for (const anchor of document.querySelectorAll('a')) {
    const href = anchor.getAttribute('href');
    if (href === '' || href === '#')
      findings.push(
        item(anchor, url, {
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
      findings.push(
        item(anchor, url, {
          ruleId: 'security.javascript-url',
          title: 'Dangerous JavaScript URL scheme',
          description: 'A link executes JavaScript from its href.',
          whyItMatters: 'JavaScript URLs mix code and navigation and can become an injection sink.',
          category: 'Security',
          severity: 'Medium',
          confidence: 'Likely',
          recommendation: 'Use an event listener and validate any data that influences navigation.',
          references: refs,
          summary: 'javascript: URL detected; exploitability was not tested',
        }),
      );
    if (anchor.target === '_blank') {
      const rel = new Set(anchor.rel.toLowerCase().split(/\s+/));
      if (!rel.has('noopener'))
        findings.push(
          item(anchor, url, {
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
  }

  for (const input of document.querySelectorAll('input:not([type="hidden"]), textarea, select')) {
    const control = input as HTMLInputElement;
    const named =
      control.getAttribute('aria-label') ||
      control.getAttribute('aria-labelledby') ||
      (control.id && document.querySelector(`label[for="${CSS.escape(control.id)}"]`)) ||
      control.closest('label');
    if (!named)
      findings.push(
        item(input, url, {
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
  }

  for (const button of document.querySelectorAll('button')) {
    const name =
      button.textContent?.trim() ||
      button.getAttribute('aria-label') ||
      button.getAttribute('aria-labelledby') ||
      button.getAttribute('title');
    if (!name)
      findings.push(
        item(button, url, {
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
  }

  for (const frame of document.querySelectorAll('iframe')) {
    if (!frame.title)
      findings.push(
        item(frame, url, {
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
    if (!frame.hasAttribute('sandbox'))
      findings.push(
        item(frame, url, {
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
  }

  let previousHeading = 0;
  for (const heading of document.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
    const level = Number(heading.tagName.slice(1));
    if (previousHeading && level > previousHeading + 1)
      findings.push(
        item(heading, url, {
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
          summary: `Heading jumps from h${previousHeading} to h${level}`,
        }),
      );
    previousHeading = level;
  }

  for (const resource of document.querySelectorAll('script[src], link[rel="stylesheet"][href]')) {
    const raw =
      resource instanceof HTMLScriptElement ? resource.src : (resource as HTMLLinkElement).href;
    try {
      const resourceUrl = new URL(raw, url);
      if (resourceUrl.origin !== new URL(url).origin && !resource.hasAttribute('integrity'))
        findings.push(
          item(resource, url, {
            ruleId: 'security.external-resource-sri',
            title: 'Cross-origin resource has no integrity metadata',
            description:
              'An external script or stylesheet is loaded without Subresource Integrity.',
            whyItMatters:
              'If the third-party host or delivery path is compromised, modified code or CSS may be accepted.',
            category: 'Security',
            severity: resource instanceof HTMLScriptElement ? 'Medium' : 'Low',
            confidence: 'Potential',
            recommendation:
              'For versioned third-party assets, add a valid integrity hash and compatible crossorigin attribute; use trusted self-hosting when appropriate.',
            references: [
              'https://developer.mozilla.org/en-US/docs/Web/Security/Subresource_Integrity',
            ],
            summary: `Cross-origin ${resource.tagName.toLowerCase()} from ${resourceUrl.origin} lacks integrity`,
          }),
        );
    } catch {
      /* Invalid URLs are handled by the browser and network diagnostics. */
    }
  }

  for (const form of document.querySelectorAll('form')) {
    const action = form.action;
    if (new URL(url).protocol === 'https:' && action.startsWith('http:'))
      findings.push(
        item(form, url, {
          ruleId: 'security.insecure-form-action',
          title: 'Secure page submits to HTTP',
          description: 'The form action downgrades from HTTPS to HTTP.',
          whyItMatters: 'Submitted data can be intercepted or modified.',
          category: 'Security',
          severity: 'High',
          confidence: 'Confirmed',
          recommendation: 'Submit the form to an HTTPS endpoint.',
          references: refs,
          summary: `Form action uses HTTP: ${redactUrl(action)}`,
        }),
      );
  }

  for (const element of document.querySelectorAll('*')) {
    for (const attribute of [...element.attributes]) {
      if (/^on/i.test(attribute.name))
        findings.push(
          item(element, url, {
            ruleId: 'security.inline-handler',
            title: 'Inline event handler',
            description: 'Executable JavaScript is stored in an HTML attribute.',
            whyItMatters:
              'Inline handlers make a strict CSP harder and can amplify markup injection.',
            category: 'Security',
            severity: 'Low',
            confidence: 'Potential',
            recommendation:
              'Move the handler to addEventListener and adopt a nonce/hash-based CSP.',
            references: refs,
            summary: `${attribute.name} inline handler detected`,
          }),
        );
    }
  }

  const nodeCount = document.querySelectorAll('*').length;
  const rootElement = document instanceof Document ? document.body : document.host;
  if (nodeCount > settings.maxDomNodes && rootElement)
    findings.push(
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

  let maxDepth = 0;
  for (const element of document.querySelectorAll('*')) {
    let depth = 0;
    let parent: Element | null = element;
    while (parent && depth <= 50) {
      depth += 1;
      parent = parent.parentElement;
    }
    maxDepth = Math.max(maxDepth, depth);
  }
  if (maxDepth > settings.maxDomDepth && rootElement)
    findings.push(
      item(rootElement, url, {
        ruleId: 'performance.dom-depth',
        title: 'Deep DOM nesting',
        description: 'The document contains a deeply nested element path.',
        whyItMatters:
          'Deep trees complicate maintenance and can increase selector, layout, and rendering work.',
        category: 'Performance',
        severity: 'Low',
        confidence: 'Likely',
        recommendation: 'Flatten unnecessary wrapper elements and component nesting.',
        references: refs,
        summary: `Maximum observed DOM depth: ${maxDepth}`,
      }),
    );

  return findings;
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
        `DOM 탐색이 ${settings.domTimeBudgetMs}ms 성능 예산에 도달해 안전하게 중단되었습니다.`,
      );
      break;
    }
    const root = queue.shift();
    if (!root || visited.has(root)) continue;
    visited.add(root);
    const elements = [...root.querySelectorAll('*')];
    inspectedNodes += elements.length;
    findings.push(...analyzeDom(root, url, settings));
    for (const element of elements) {
      const shadow = element.shadowRoot;
      if (shadow && shadowRoots < settings.maxShadowRoots) {
        shadowRoots += 1;
        queue.push(shadow);
      }
      if (element instanceof HTMLIFrameElement && sameOriginFrames < settings.maxSameOriginFrames) {
        try {
          const child = element.contentDocument;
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
    warnings.push(`섀도우 루트 탐색 한도(${settings.maxShadowRoots}개)에 도달했습니다.`);
  if (sameOriginFrames >= settings.maxSameOriginFrames && settings.maxSameOriginFrames > 0)
    warnings.push(`동일 출처 iframe 탐색 한도(${settings.maxSameOriginFrames}개)에 도달했습니다.`);
  return { findings, sameOriginFrames, shadowRoots, inspectedNodes, warnings };
}
