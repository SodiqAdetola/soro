// Spec 002 T019, T022 (contracts/local-api.md "Local server security"): every refusal, each in a
// request that fails only that one check, ends the request with its code and runs nothing: the
// API handler (and so every command, backend call and Keychain read) is never reached.
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newConsoleToken } from '../../src/console-server/console-token.ts';
import { startConsoleServer, type ConsoleServer } from '../../src/console-server/server.ts';
import { raw } from './http.ts';

function staticDir() {
  const dir = mkdtempSync(path.join(tmpdir(), 'soro-console-dist-'));
  writeFileSync(
    path.join(dir, 'index.html'),
    '<!doctype html><html><body><script id="_R_">globalThis.x=true;</script></body></html>',
  );
  mkdirSync(path.join(dir, '_expo'));
  writeFileSync(path.join(dir, '_expo', 'app.js'), 'console.log(1)');
  return dir;
}

const servers: ConsoleServer[] = [];
afterEach(async () => {
  while (servers.length) await servers.pop()!.close();
});

async function start() {
  const token = newConsoleToken();
  const api = vi.fn(async () => ({
    status: 200,
    body: { ok: true, data: 'ran', errors: [], warnings: [] },
  }));
  const logs: string[] = [];
  const dist = staticDir();
  const server = await startConsoleServer({
    port: 0,
    staticDir: dist,
    token,
    api,
    log: (l) => logs.push(l),
  });
  servers.push(server);
  const origin = `http://127.0.0.1:${server.port}`;
  const ok = { Origin: origin, 'X-Soro-Console-Token': token.value };
  return { server, token, api, logs, origin, ok, dist };
}

const code = (r: { json: () => { errors: { code: string }[] } }) => r.json().errors[0]?.code;

describe('local server security (written first)', () => {
  it('a request that passes every check reaches the API', async () => {
    const { server, api, ok } = await start();
    const r = await raw(server.port, { path: '/local/v1/session', headers: ok });
    expect(r.status).toBe(200);
    expect(api).toHaveBeenCalledTimes(1);
  });

  it('wrong Host → 421 WRONG_HOST, for the API and for static files', async () => {
    const { server, api, ok } = await start();
    for (const p of ['/local/v1/session', '/', '/_expo/app.js']) {
      const r = await raw(server.port, { path: p, host: 'evil.example:80', headers: ok });
      expect(r.status).toBe(421);
      expect(code(r)).toBe('WRONG_HOST');
    }
    // A rebinding attack's Host names an attacker's domain on the right port.
    const r = await raw(server.port, { host: `evil.example:${server.port}`, headers: ok });
    expect(r.status).toBe(421);
    const none = await raw(server.port, { host: null, headers: ok });
    expect(none.status).toBe(421);
    expect(api).not.toHaveBeenCalled();
  });

  it('accepts localhost:<port> as well as 127.0.0.1:<port>', async () => {
    const { server, api, token } = await start();
    const r = await raw(server.port, {
      path: '/local/v1/session',
      host: `localhost:${server.port}`,
      headers: { Origin: `http://localhost:${server.port}`, 'X-Soro-Console-Token': token.value },
    });
    expect(r.status).toBe(200);
    expect(api).toHaveBeenCalledTimes(1);
  });

  it('a foreign Origin → 403 WRONG_ORIGIN, for the API and for static files', async () => {
    const { server, api, token } = await start();
    for (const [method, p] of [
      ['GET', '/local/v1/session'],
      ['POST', '/local/v1/decisions'],
      ['GET', '/'],
    ] as const) {
      const r = await raw(server.port, {
        method,
        path: p,
        headers: { Origin: 'http://evil.example', 'X-Soro-Console-Token': token.value },
        ...(method === 'POST' ? { body: {} } : {}),
      });
      expect(r.status).toBe(403);
      expect(code(r)).toBe('WRONG_ORIGIN');
    }
    // The right host on another port is another origin.
    const other = await raw(server.port, {
      path: '/local/v1/session',
      headers: {
        Origin: `http://127.0.0.1:${server.port + 1}`,
        'X-Soro-Console-Token': token.value,
      },
    });
    expect(other.status).toBe(403);
    expect(api).not.toHaveBeenCalled();
  });

  it('a POST to the API without Origin → 403 WRONG_ORIGIN', async () => {
    const { server, api, token } = await start();
    const r = await raw(server.port, {
      method: 'POST',
      path: '/local/v1/decisions',
      headers: { 'X-Soro-Console-Token': token.value },
      body: {},
    });
    expect(r.status).toBe(403);
    expect(code(r)).toBe('WRONG_ORIGIN');
    expect(api).not.toHaveBeenCalled();
  });

  it('a missing console token → 401 CONSOLE_TOKEN, on GET too', async () => {
    const { server, api, origin } = await start();
    for (const method of ['GET', 'POST']) {
      const r = await raw(server.port, {
        method,
        path: '/local/v1/session',
        headers: { Origin: origin },
        ...(method === 'POST' ? { body: {} } : {}),
      });
      expect(r.status).toBe(401);
      expect(code(r)).toBe('CONSOLE_TOKEN');
    }
    expect(api).not.toHaveBeenCalled();
  });

  it('a wrong console token → 401 CONSOLE_TOKEN', async () => {
    const { server, api, origin, token } = await start();
    for (const wrong of [
      'x',
      token.value.slice(0, -1),
      `${token.value}x`,
      token.value.toUpperCase(),
    ]) {
      const r = await raw(server.port, {
        path: '/local/v1/session',
        headers: { Origin: origin, 'X-Soro-Console-Token': wrong },
      });
      expect(r.status).toBe(401);
      expect(code(r)).toBe('CONSOLE_TOKEN');
    }
    expect(api).not.toHaveBeenCalled();
  });

  it('a token from a previous server start → 401 CONSOLE_TOKEN', async () => {
    const first = await start();
    const old = first.token.value;
    await servers.pop()!.close();
    const second = await start();
    expect(second.token.value).not.toBe(old);
    const r = await raw(second.server.port, {
      path: '/local/v1/session',
      headers: { Origin: second.origin, 'X-Soro-Console-Token': old },
    });
    expect(r.status).toBe(401);
    expect(code(r)).toBe('CONSOLE_TOKEN');
    expect(second.api).not.toHaveBeenCalled();
  });

  it('static files need Host and Origin checks only, and carry a strict CSP', async () => {
    const { server, api } = await start();
    const r = await raw(server.port, { path: '/' });
    expect(r.status).toBe(200);
    expect(r.text).toContain('<!doctype html>');
    const csp = String(r.headers['content-security-policy']);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toMatch(/script-src 'self' 'sha256-[A-Za-z0-9+/=]+'/);
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect((await raw(server.port, { path: '/_expo/app.js' })).status).toBe(200);
    expect(api).not.toHaveBeenCalled();
  });

  it('never serves a file outside the static directory', async () => {
    const { server } = await start();
    for (const p of ['/../package.json', '/%2e%2e/package.json', '/_expo/../../etc/passwd']) {
      const r = await raw(server.port, { path: p });
      expect([400, 404]).toContain(r.status);
      expect(r.text).not.toContain('"name"');
    }
  });

  it('listens on 127.0.0.1 only, not on any other address', async () => {
    const { server, token } = await start();
    expect(server.address).toBe('127.0.0.1');
    const external = Object.values(networkInterfaces())
      .flat()
      .find((i) => i && i.family === 'IPv4' && !i.internal);
    if (external) {
      await expect(
        raw(server.port, {
          address: external.address,
          host: `127.0.0.1:${server.port}`,
          headers: { 'X-Soro-Console-Token': token.value },
        }),
      ).rejects.toThrow(/ECONNREFUSED/);
    }
  });
});

describe('the console token never leaves the startup line (T022)', () => {
  it('is in no response body or header and no log line, and the server writes no file', async () => {
    const { server, token, logs, origin, ok, dist } = await start();
    const before = readdirSync(dist, { recursive: true }).sort();
    const responses = await Promise.all([
      raw(server.port, { path: '/local/v1/session', headers: ok }),
      raw(server.port, { path: '/local/v1/session', headers: { Origin: origin } }),
      raw(server.port, {
        path: '/local/v1/session',
        headers: { ...ok, 'X-Soro-Console-Token': 'bad' },
      }),
      raw(server.port, { path: '/', host: 'evil.example' }),
      raw(server.port, { method: 'POST', path: '/local/v1/decisions', headers: ok, body: {} }),
      raw(server.port, { path: '/' }),
      raw(server.port, { path: '/missing.js' }),
    ]);
    for (const r of responses) {
      expect(r.text).not.toContain(token.value);
      expect(JSON.stringify(r.headers)).not.toContain(token.value);
    }
    expect(logs.filter((l) => l.includes(token.value))).toEqual([]);
    expect(readdirSync(dist, { recursive: true }).sort()).toEqual(before);
  });
});
