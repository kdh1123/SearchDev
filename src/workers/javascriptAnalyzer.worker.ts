import { analyzeJavaScriptAst } from '../analyzers/javascriptAst';

self.addEventListener('message', (event: MessageEvent) => {
  const data = event.data as { id: string; source: string; file: string; pageUrl: string };
  try {
    self.postMessage({
      id: data.id,
      findings: analyzeJavaScriptAst(data.source, data.file, data.pageUrl),
    });
  } catch (error) {
    self.postMessage({
      id: data.id,
      findings: [],
      error: error instanceof Error ? error.message : 'AST 분석에 실패했습니다.',
    });
  }
});
