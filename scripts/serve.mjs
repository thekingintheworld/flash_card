// Tiny static file server for trying the app locally: node scripts/serve.mjs [port]
// (Opening index.html directly also works; this is only needed for offline caching tests.)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

// server.overrides (for tests): '/js/app.js' -> text to serve instead of the file.
// server.offline = true: drop every connection, like a phone with no internet.
export function startServer(port = 0) {
  const server = http.createServer((req, res) => {
    if (server.offline) { req.socket.destroy(); return; }
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (server.overrides.has(urlPath)) {
      res.writeHead(200, { 'content-type': TYPES[path.extname(urlPath)] || 'text/plain', 'cache-control': 'no-cache' });
      res.end(server.overrides.get(urlPath));
      return;
    }
    let file = path.normalize(path.join(ROOT, urlPath));
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    if (urlPath.endsWith('/')) file = path.join(file, 'index.html');
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
      res.end(data);
    });
  });
  server.overrides = new Map();
  server.offline = false;
  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2]) || 8080;
  startServer(port).then(() => console.log(`IELTS Flashcards running at http://localhost:${port}/  (Ctrl+C to stop)`));
}
