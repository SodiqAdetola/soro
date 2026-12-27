// The local bridge's HTTP server (spec 002 T021; research D1, D5; contracts/local-api.md "Local
// server security"). node:http, no framework. It listens on 127.0.0.1 only and checks every
// request in the contract's order, the first failure ending it before anything else runs:
//
//   1. Host is exactly 127.0.0.1:<port> or localhost:<port>       else 421 WRONG_HOST
//   2. An Origin, when present, is the console's own; a non-GET   else 403 WRONG_ORIGIN
//      API request must carry one
//   3. API requests carry the per-session console token            else 401 CONSOLE_TOKEN
//   4. the API handler: the reviewer's session, then the operation (auth.ts, routes.ts)
//
// Static files (the console's own public code, console/dist) need only checks 1 and 2, and are
// served with a strict Content-Security-Policy. Responses are `Outcome`-shaped JSON. Nothing is
// logged but the method, path and status; never a header, a body or the token.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import type { Outcome } from '../lib/command.ts';
import type { ConsoleToken } from './console-token.ts';

export const API_PREFIX = '/local/v1';
const MAX_BODY_BYTES = 1_000_000;

export type ApiRequest = {
  method: string;
  /** The path after `/local/v1`, e.g. `/session`. */
  path: string;
  query: URLSearchParams;
  /** Lower-cased header names. */
  headers: Record<string, string | undefined>;
  body: unknown;
};

export type ApiResult =
  { status: number; body: Outcome } | { status: number; bytes: Uint8Array; contentType: string };

export type ApiHandler = (req: ApiRequest) => Promise<ApiResult>;

export type ConsoleServer = {
  port: number;
  address: string;
  origin: string;
  close(): Promise<void>;
};

export type ConsoleServerOptions = {
  /** 0 picks a free port. */
  port: number;
  /** The console's static export (console/dist). */
  staticDir: string;
  token: ConsoleToken;
  api: ApiHandler;
  /** Origins the console's page may connect to besides its own (the backend, for sign-in). */
  connectOrigins?: readonly string[];
  log?: (line: string) => void;
};

const refusal = (code: string, message: string): Outcome => ({
  ok: false,
  errors: [{ code, message }],
  warnings: [],
});

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const COMMON_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

/** The CSP for an HTML page: its inline scripts are allowed by hash, nothing else inline. */
function contentSecurityPolicy(html: string, connectOrigins: readonly string[]): string {
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
    (m) => `'sha256-${createHash('sha256').update(m[1]!, 'utf8').digest('base64')}'`,
  );
  return [
    "default-src 'self'",
    `script-src 'self'${hashes.map((h) => ` ${h}`).join('')}`,
    // react-native-web writes its styles into the page at run time.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self' data:",
    `connect-src 'self'${connectOrigins.map((o) => ` ${o}`).join('')}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

function sendJson(res: ServerResponse, status: number, body: Outcome) {
  res.writeHead(status, {
    ...COMMON_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

async function readJsonBody(
  req: IncomingMessage,
): Promise<{ ok: true; body: unknown } | { ok: false }> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) return { ok: false };
    chunks.push(chunk as Buffer);
  }
  if (!size) return { ok: true, body: undefined };
  try {
    return { ok: true, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown };
  } catch {
    return { ok: false };
  }
}

/** The file a static path names inside `root`, following Expo Router's static export: an exact
 * file, `<path>.html`, `<path>/index.html`, then a dynamic segment (`[param]`) at each level.
 * Never anything outside `root`. */
export function resolveStatic(root: string, urlPath: string): string | undefined {
  const segments = urlPath.split('/').filter(Boolean);
  if (segments.some((s) => s === '..' || s === '.' || s.includes('\\') || s.includes('\0'))) {
    return undefined;
  }
  const inside = (p: string) => {
    try {
      const real = realpathSync(p);
      return real === root || real.startsWith(root + path.sep) ? real : undefined;
    } catch {
      return undefined;
    }
  };
  const isFile = (p: string) => existsSync(p) && statSync(p).isFile();
  const walk = (dir: string, rest: string[]): string | undefined => {
    if (!rest.length) {
      const index = path.join(dir, 'index.html');
      return isFile(index) ? index : undefined;
    }
    const [head, ...tail] = rest as [string, ...string[]];
    const exact = path.join(dir, head);
    if (!tail.length) {
      if (isFile(exact)) return exact;
      if (isFile(`${exact}.html`)) return `${exact}.html`;
    }
    if (existsSync(exact) && statSync(exact).isDirectory()) {
      const found = walk(exact, tail);
      if (found) return found;
    }
    let entries: string[] = [];
    try {
      entries = readdirSync(dir);
    } catch {
      return undefined;
    }
    for (const e of entries.filter((e) => /^\[[^\]]+\]/.test(e)).sort()) {
      const p = path.join(dir, e);
      if (!tail.length && e.endsWith('.html') && isFile(p)) return p;
      if (statSync(p).isDirectory()) {
        const found = walk(p, tail);
        if (found) return found;
      }
    }
    return undefined;
  };
  const found = walk(root, segments);
  return found ? inside(found) : undefined;
}

export function startConsoleServer(opts: ConsoleServerOptions): Promise<ConsoleServer> {
  const log = opts.log ?? (() => {});
  const root = realpathSync(opts.staticDir);
  let port = opts.port;
  const hosts = () => [`127.0.0.1:${port}`, `localhost:${port}`];
  const origins = () => hosts().map((h) => `http://${h}`);

  // Node would answer a missing Host with its own 400; the Host check below refuses it with 421.
  const server = createServer({ requireHostHeader: false }, (req, res) => {
    void handle(req, res).catch(() => {
      if (!res.headersSent) sendJson(res, 500, refusal('CRASH', 'The console server failed.'));
      else res.end();
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const done = (status: number) => log(`${method} ${url.pathname} ${status}`);

    // 1. Host (stops DNS rebinding), for every request.
    if (!hosts().includes(req.headers.host ?? '')) {
      sendJson(res, 421, refusal('WRONG_HOST', 'This server answers only on its own address.'));
      return done(421);
    }
    const isApi = url.pathname === API_PREFIX || url.pathname.startsWith(`${API_PREFIX}/`);
    // 2. Origin: the console's own when present; required on non-GET API requests.
    const origin = req.headers.origin;
    if (
      (origin !== undefined && !origins().includes(origin)) ||
      (origin === undefined && isApi && method !== 'GET' && method !== 'HEAD')
    ) {
      sendJson(res, 403, refusal('WRONG_ORIGIN', 'Requests must come from the console itself.'));
      return done(403);
    }

    if (!isApi) return serveStatic(method, url.pathname, res, done);

    // 3. The per-session console token.
    const sent = req.headers['x-soro-console-token'];
    if (!opts.token.matches(typeof sent === 'string' ? sent : undefined)) {
      sendJson(
        res,
        401,
        refusal('CONSOLE_TOKEN', 'Open the console from the link `soro console` printed.'),
      );
      return done(401);
    }

    const body = await readJsonBody(req);
    if (!body.ok) {
      sendJson(res, 400, refusal('VALIDATION', 'The request body is not valid JSON.'));
      return done(400);
    }
    const headers: Record<string, string | undefined> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      headers[k] = Array.isArray(v) ? v.join(', ') : v;
    }
    // 4. The reviewer's session and the operation.
    const result = await opts.api({
      method,
      path: url.pathname.slice(API_PREFIX.length) || '/',
      query: url.searchParams,
      headers,
      body: body.body,
    });
    if ('bytes' in result) {
      res.writeHead(result.status, {
        ...COMMON_HEADERS,
        'Content-Type': result.contentType,
        'Cache-Control': 'no-store',
      });
      res.end(result.bytes);
    } else {
      sendJson(res, result.status, result.body);
    }
    done(result.status);
  }

  function serveStatic(
    method: string,
    pathname: string,
    res: ServerResponse,
    done: (status: number) => void,
  ) {
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, 405, refusal('METHOD', 'Static files are read-only.'));
      return done(405);
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      sendJson(res, 400, refusal('VALIDATION', 'Bad path.'));
      return done(400);
    }
    const file = resolveStatic(root, decoded);
    const notFound = file ? undefined : resolveStatic(root, '/+not-found');
    const chosen = file ?? notFound;
    if (!chosen) {
      sendJson(res, 404, refusal('NOT_FOUND', 'No such page.'));
      return done(404);
    }
    const status = file ? 200 : 404;
    const bytes = readFileSync(chosen);
    const type = CONTENT_TYPES[path.extname(chosen)] ?? 'application/octet-stream';
    const headers: Record<string, string> = {
      ...COMMON_HEADERS,
      'Content-Type': type,
      'Cache-Control': chosen.includes(`${path.sep}_expo${path.sep}`)
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
    };
    if (type.startsWith('text/html')) {
      headers['Content-Security-Policy'] = contentSecurityPolicy(
        bytes.toString('utf8'),
        opts.connectOrigins ?? [],
      );
    }
    res.writeHead(status, headers);
    res.end(method === 'HEAD' ? undefined : bytes);
    done(status);
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    // Loopback only: never 0.0.0.0 or ::.
    server.listen(opts.port, '127.0.0.1', () => {
      const a = server.address();
      if (!a || typeof a === 'string') return reject(new Error('no address'));
      port = a.port;
      resolve({
        port,
        address: a.address,
        origin: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise<void>((r) => {
            server.closeAllConnections();
            server.close(() => r());
          }),
      });
    });
  });
}
