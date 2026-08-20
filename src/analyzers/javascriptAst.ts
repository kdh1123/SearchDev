import { parse, type Node } from 'acorn';
import { createFinding } from '../core/findings';
import type { Finding } from '../types/finding';

type AstNode = Node & Record<string, unknown>;

const sourceNames = new Set([
  'location',
  'location.href',
  'location.search',
  'location.hash',
  'document.URL',
  'document.documentURI',
  'document.referrer',
  'document.cookie',
  'window.name',
  'event.data',
  'localStorage.getItem',
  'sessionStorage.getItem',
]);
const sanitizerNames = new Set([
  'DOMPurify.sanitize',
  'sanitizeHtml',
  '$sanitize',
  'escapeHtml',
  'encodeURI',
  'encodeURIComponent',
  'trustedTypes.createPolicy',
]);
const sinkNames = new Set([
  'innerHTML',
  'outerHTML',
  'insertAdjacentHTML',
  'document.write',
  'eval',
  'Function',
  'setTimeout',
  'setInterval',
]);

function children(node: AstNode): AstNode[] {
  const result: AstNode[] = [];
  for (const [key, value] of Object.entries(node)) {
    if (key === 'parent' || key === 'loc') continue;
    if (Array.isArray(value))
      result.push(...value.filter((item): item is AstNode => Boolean(item?.type)));
    else if (value && typeof value === 'object' && 'type' in value) result.push(value as AstNode);
  }
  return result;
}

function nameOf(node: AstNode | null | undefined): string {
  if (!node) return '';
  if (node.type === 'Identifier') return String(node.name ?? '');
  if (node.type === 'ThisExpression') return 'this';
  if (node.type === 'Literal') return String(node.value ?? '');
  if (node.type === 'MemberExpression') {
    const object = nameOf(node.object as AstNode);
    const property = nameOf(node.property as AstNode);
    return object && property ? `${object}.${property}` : property;
  }
  if (node.type === 'CallExpression') return nameOf(node.callee as AstNode);
  return '';
}

function includesTainted(node: AstNode | undefined, tainted: Set<string>): boolean {
  if (!node) return false;
  const name = nameOf(node);
  if (sourceNames.has(name) || [...sourceNames].some((source) => name.endsWith(source)))
    return true;
  if (node.type === 'CallExpression' && sanitizerNames.has(nameOf(node.callee as AstNode)))
    return false;
  if (node.type === 'Identifier' && tainted.has(String(node.name))) return true;
  return children(node).some((child) => includesTainted(child, tainted));
}

function sinkValue(node: AstNode): AstNode | undefined {
  if (node.type === 'AssignmentExpression') return node.right as AstNode;
  if (node.type === 'CallExpression') return (node.arguments as AstNode[] | undefined)?.[0];
  return undefined;
}

function sinkName(node: AstNode): string {
  if (node.type === 'AssignmentExpression')
    return (
      nameOf(node.left as AstNode)
        .split('.')
        .at(-1) ?? ''
    );
  if (node.type === 'CallExpression')
    return (
      nameOf(node.callee as AstNode)
        .split('.')
        .at(-1) ?? ''
    );
  return '';
}

export function analyzeJavaScriptAst(source: string, file: string, pageUrl: string): Finding[] {
  let root: AstNode;
  try {
    root = parse(source, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      locations: true,
      allowHashBang: true,
    }) as unknown as AstNode;
  } catch {
    try {
      root = parse(source, {
        ecmaVersion: 'latest',
        sourceType: 'script',
        locations: true,
      }) as unknown as AstNode;
    } catch {
      return [];
    }
  }
  const nodes: AstNode[] = [];
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    if (!node) continue;
    nodes.push(node);
    stack.push(...children(node));
  }
  const tainted = new Set<string>();
  for (let pass = 0; pass < 4; pass += 1) {
    for (const node of nodes) {
      if (node.type === 'VariableDeclarator' && includesTainted(node.init as AstNode, tainted)) {
        const name = nameOf(node.id as AstNode);
        if (name) tainted.add(name);
      }
      if (node.type === 'AssignmentExpression' && includesTainted(node.right as AstNode, tainted)) {
        const name = nameOf(node.left as AstNode);
        if (name && !sinkNames.has(name.split('.').at(-1) ?? '')) tainted.add(name);
      }
    }
  }
  const findings: Finding[] = [];
  for (const node of nodes) {
    const sink = sinkName(node);
    if (!sinkNames.has(sink) || !includesTainted(sinkValue(node), tainted)) continue;
    const line = (node.loc as { start?: { line?: number } } | undefined)?.start?.line;
    findings.push(
      createFinding({
        ruleId: 'javascript.ast-source-sink',
        title: 'AST 분석에서 확인된 잠재적 데이터 흐름',
        description: `브라우저 입력에서 ${sink} 기능으로 이어질 수 있는 변수 흐름을 구문 트리에서 찾았습니다.`,
        whyItMatters:
          '외부 입력이 HTML 또는 코드 실행 기능에 도달하면 화면 변조나 스크립트 실행으로 이어질 수 있습니다.',
        category: 'JavaScript',
        severity: 'High',
        confidence: 'Likely',
        url: pageUrl,
        origin: new URL(pageUrl).origin,
        sourceFile: file,
        line,
        evidence: {
          summary: `${[...tainted].slice(0, 5).join(', ') || '브라우저 입력'} → ${sink} 흐름 후보`,
          snippet: source
            .split('\n')
            .slice(Math.max(0, (line ?? 1) - 2), (line ?? 1) + 1)
            .join(' ')
            .slice(0, 320),
          metadata: { analyzer: 'AST worker', frameworkSanitizerModel: true },
        },
        recommendation:
          'DOMPurify, Angular $sanitize, Trusted Types 같은 문맥별 정제 기능을 사용하고 문자열 기반 실행 기능을 안전한 DOM API로 바꾸세요.',
        references: ['https://owasp.org/www-community/attacks/DOM_Based_XSS'],
      }),
    );
  }
  return findings;
}
