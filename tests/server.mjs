// SPDX-FileCopyrightText: 2026 Magritte Technologies Private Limited
// SPDX-License-Identifier: MIT
//
// Static file server for the browser tests: 127.0.0.1, a random port, the repository as its root.
// Every response can carry a Content-Security-Policy chosen per path; every request is recorded.
//
//   const srv = await startServer({ csp: (path) => path.endsWith('strict.html') ? "default-src 'self'" : null });
//   srv.origin   'http://127.0.0.1:<port>'
//   srv.served   [{path, status}] in arrival order
//   await srv.close()

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.yaml': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * @param {{root?: string, csp?: (path: string) => string|null|undefined, pages?: Record<string, string>}} [opts]
 *   pages: extra in-memory responses by path (HTML or JS by extension)
 */
export function startServer(opts = {}) {
  const root = resolve(opts.root ?? ROOT);
  const cspFor = opts.csp ?? (() => null);
  const pages = opts.pages ?? {};
  const served = [];
  const server = createServer(async (req, res) => {
    let path;
    try { path = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { path = '/'; }
    const send = (status, type, body) => {
      served.push({ path, status });
      const headers = { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
      const csp = cspFor(path);
      if (csp) headers['content-security-policy'] = csp;
      res.writeHead(status, headers);
      res.end(body);
    };
    if (Object.prototype.hasOwnProperty.call(pages, path)) return send(200, TYPES[extname(path)] ?? TYPES['.html'], pages[path]);
    const file = normalize(join(root, path));
    if (!file.startsWith(root + sep) || file.split(sep).includes('.git')) return send(403, 'text/plain', 'forbidden');
    try {
      if (!(await stat(file)).isFile()) throw new Error('not a file');
      return send(200, TYPES[extname(file)] ?? 'application/octet-stream', await readFile(file));
    } catch {
      return send(404, 'text/plain', 'not found');
    }
  });
  return new Promise((ok, fail) => {
    server.on('error', fail);
    server.listen(0, '127.0.0.1', () => {
      ok({
        origin: `http://127.0.0.1:${server.address().port}`,
        served,
        close: () => new Promise((done) => { server.closeAllConnections?.(); server.close(() => done()); }),
      });
    });
  });
}
