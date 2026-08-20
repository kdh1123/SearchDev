import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const fixture = await readFile(new URL('index.html', import.meta.url));
createServer((request, response) => {
  if (request.url === '/missing.png' || request.url === '/404') {
    response.writeHead(404);
    response.end('missing');
    return;
  }
  if (request.url === '/500') {
    response.writeHead(500);
    response.end('error');
    return;
  }
  if (request.url === '/slow') {
    setTimeout(() => {
      response.writeHead(200);
      response.end('slow');
    }, 2500);
    return;
  }
  response.writeHead(200, { 'content-type': 'text/html' });
  response.end(fixture);
}).listen(4179, '127.0.0.1');
