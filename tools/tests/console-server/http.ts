// A raw HTTP client for the bridge tests: node:http, so a test can send any Host, Origin or
// header exactly (fetch would set or forbid some of them).
import { request } from 'node:http';

export type RawResponse = {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: string;
  json: () => { ok: boolean; data?: unknown; errors: { code: string }[]; warnings: unknown[] };
};

export function raw(
  port: number,
  opts: {
    method?: string;
    path?: string;
    host?: string | null;
    headers?: Record<string, string>;
    body?: unknown;
    address?: string;
  } = {},
): Promise<RawResponse> {
  const body = opts.body === undefined ? undefined : JSON.stringify(opts.body);
  const headers: Record<string, string> = {
    ...(opts.host === null ? {} : { Host: opts.host ?? `127.0.0.1:${port}` }),
    ...(body ? { 'Content-Type': 'application/json' } : {}),
    ...opts.headers,
  };
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: opts.address ?? '127.0.0.1',
        port,
        method: opts.method ?? 'GET',
        path: opts.path ?? '/',
        headers,
        setHost: false,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            text,
            json: () => JSON.parse(text),
          });
        });
      },
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}
