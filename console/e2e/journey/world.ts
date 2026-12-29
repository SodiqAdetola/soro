// What the journey drives besides the browser: the world's folders, the console's process (stopped
// and started as a maintainer would, or killed), the backend's records, and `soro` commands.
import { execFileSync, spawnSync, type ChildProcess } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect } from '@playwright/test';
import { spawnGroup, stopGroups } from '../processes.ts';

export type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const repoRoot = path.resolve(__dirname, '../../..');
const tools = path.join(repoRoot, 'tools');
const fixture = path.join(tools, 'tests/fixtures/journey');
const EMAIL = 'journey@example.com';
export const COURSE = 'zz-journey';
export const UNIT = 'u1';
export const LANGUAGE = 'zz-synthetic';

const stack = (...args: string[]) =>
  execFileSync(process.execPath, [path.join(repoRoot, 'scripts/test-stack.mjs'), ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });

export class World {
  readonly env: Record<string, string>;
  readonly base: string;
  readonly course: string;
  readonly runs: string;
  readonly private: string;
  private child: ChildProcess | undefined;
  private port = 0;
  private admin = { token: '', until: 0 };

  constructor() {
    stack('reset');
    stack('reviewer', EMAIL, 'rev-zz-01', `${LANGUAGE},en`);
    this.env = JSON.parse(stack('env').trim().split('\n').at(-1)!) as Record<string, string>;
    this.base = execFileSync('pnpm', ['-s', 'exec', 'tsx', path.join(fixture, 'make.ts')], {
      cwd: tools,
      encoding: 'utf8',
    }).trim();
    this.private = path.join(this.base, 'private');
    this.course = path.join(this.private, 'content/courses', COURSE);
    this.runs = path.join(this.private, 'content/drafts', COURSE);
  }

  /** The newest sign-in code sent since `since`. */
  async code(since: number): Promise<string> {
    const mail = `${this.env.SORO_LOCAL_MAIL_URL}/api/v1`;
    for (let i = 0; i < 60; i++) {
      const list = (await (await fetch(`${mail}/messages`)).json()) as Json;
      const m = list.messages?.find((x: Json) => Date.parse(x.Created) >= since - 1000);
      if (m) {
        const message = (await (await fetch(`${mail}/message/${m.ID}`)).json()) as Json;
        const code = /\b(\d{6})\b/.exec(message.Text ?? '')?.[1];
        if (code) return code;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error('no sign-in code arrived');
  }
  readonly email = EMAIL;

  /** The maintainer's own session, for commands and for reading records. */
  async token(): Promise<string> {
    if (this.admin.until > Date.now()) return this.admin.token;
    const url = `${this.env.SORO_BACKEND_URL}/auth/v1`;
    const headers = {
      apikey: this.env.SORO_BACKEND_PUBLISHABLE_KEY!,
      'content-type': 'application/json',
    };
    const since = Date.now();
    await fetch(`${url}/otp`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ email: EMAIL, create_user: false }),
    });
    const token = await this.code(since);
    const r = await fetch(`${url}/verify`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ type: 'email', email: EMAIL, token }),
    });
    const s = (await r.json()) as Json;
    expect(s.access_token, JSON.stringify(s)).toBeTruthy();
    this.admin = { token: s.access_token, until: Date.now() + 40 * 60_000 };
    return this.admin.token;
  }

  private args = (...argv: string[]) => [
    '-s',
    'exec',
    'tsx',
    path.join(fixture, 'soro.ts'),
    this.base,
    ...argv,
  ];

  /** Runs one `soro` command, as the maintainer in a terminal. */
  async soro(...argv: string[]): Promise<Json> {
    const r = spawnSync('pnpm', this.args(...argv, '--json'), {
      cwd: tools,
      encoding: 'utf8',
      env: { ...process.env, ...this.env, SORO_ADMIN_ACCESS_TOKEN: await this.token() },
      maxBuffer: 1 << 26,
    });
    const line = r.stdout.trim().split('\n').at(-1) ?? '';
    try {
      return JSON.parse(line) as Json;
    } catch {
      throw new Error(`soro ${argv.join(' ')}: ${r.stdout}${r.stderr}`);
    }
  }

  /** Starts the console and returns the link it prints. It keeps its port, as the real one does. */
  async start(): Promise<string> {
    this.child = spawnGroup('pnpm', this.args('console', '--port', String(this.port)), {
      cwd: tools,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...this.env },
    });
    const child = this.child;
    const link = await new Promise<string>((resolve, reject) => {
      let out = '';
      const timer = setTimeout(
        () => reject(new Error(`the console did not start: ${out}`)),
        60_000,
      );
      const read = (chunk: Buffer) => {
        out += chunk.toString('utf8');
        const m = /http:\/\/127\.0\.0\.1:\d+\/#\S+/.exec(out);
        if (!m) return;
        clearTimeout(timer);
        resolve(m[0]);
      };
      child.stdout!.on('data', read);
      child.stderr!.on('data', read);
      child.on('exit', (code) => reject(new Error(`the console exited (${code}): ${out}`)));
    });
    child.removeAllListeners('exit');
    this.port = Number(new URL(link).port);
    return link;
  }

  /** Ctrl-C, or the machine going down in the middle of something. */
  async stop(how: 'stop' | 'kill' = 'stop') {
    const child = this.child;
    this.child = undefined;
    if (!child) return;
    if (how === 'kill') process.kill(-child.pid!, 'SIGKILL');
    await stopGroups([{ name: 'soro console', child }], 20_000);
  }

  control(c: Json) {
    writeFileSync(path.join(this.base, 'control.json'), JSON.stringify(c));
  }
  state = () => JSON.parse(readFileSync(path.join(this.base, 'providers.json'), 'utf8')) as Json;
  /** One of the course's files. */
  file = (name: string) => JSON.parse(readFileSync(path.join(this.course, name), 'utf8')) as Json[];
  spent = () => {
    try {
      return readFileSync(path.join(this.base, 'ai-calls.jsonl'), 'utf8').trim().split('\n').length;
    } catch {
      return 0;
    }
  };
  git = (...args: string[]) =>
    execFileSync('git', ['-C', this.private, ...args], { encoding: 'utf8' }).trim();

  /** Rows of the backend, read as the maintainer. */
  async rows(query: string): Promise<Json[]> {
    const r = await fetch(`${this.env.SORO_BACKEND_URL}/rest/v1/${query}`, {
      headers: {
        apikey: this.env.SORO_BACKEND_PUBLISHABLE_KEY!,
        authorization: `Bearer ${await this.token()}`,
      },
    });
    expect(r.status, query).toBe(200);
    return (await r.json()) as Json[];
  }
}
