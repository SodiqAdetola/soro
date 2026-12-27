// The browser side of the local bridge (spec 002 T033; contracts/local-api.md). Every request
// carries the reviewer's access token and the console token; the browser adds Origin. Responses
// are the bridge's `Outcome` JSON, the commands' own, so a refusal has the CLI's code (FR-007).
// Two answers change what the console shows everywhere: a refused console token (open the link
// `soro console` printed) and an ended session (sign in again).
export type Issue = {
  code: string;
  message?: string;
  path?: string;
  itemId?: string;
  [k: string]: unknown;
};

export type Outcome<T> = { ok: boolean; data?: T; errors: Issue[]; warnings: Issue[] };

export type Result<T> = { status: number; outcome: Outcome<T> };

export type BridgeEvents = {
  /** The bridge refused the console token: the console must be reopened from the link. */
  onConsoleTokenRefused?: () => void;
  /** The session ended (401 SIGN_IN): nothing was recorded by this request. */
  onSignedOut?: () => void;
};

export type BridgeClient = {
  get<T>(path: string): Promise<Result<T>>;
  post<T>(path: string, body: unknown): Promise<Result<T>>;
  /** Media bytes (clips), fetched with both tokens, for playing from a `blob:` URL. */
  blob(path: string): Promise<{ status: number; blob?: Blob; outcome?: Outcome<never> }>;
};

export const API_BASE = '/local/v1';

const unreachable = <T>(): Result<T> => ({
  status: 0,
  outcome: {
    ok: false,
    errors: [
      {
        code: 'BRIDGE_UNREACHABLE',
        message: 'The console server is not running. Start it with `pnpm soro console`.',
      },
    ],
    warnings: [],
  },
});

export function createBridgeClient(deps: {
  consoleToken: () => string | undefined;
  accessToken: () => Promise<string | undefined>;
  events?: BridgeEvents;
  fetch?: typeof fetch;
}): BridgeClient {
  const doFetch = deps.fetch ?? ((u, i) => fetch(u, i));
  async function request(path: string, init: RequestInit): Promise<Response | undefined> {
    const headers: Record<string, string> = {
      'X-Soro-Console-Token': deps.consoleToken() ?? '',
    };
    const access = await deps.accessToken();
    if (access) headers.Authorization = `Bearer ${access}`;
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    try {
      return await doFetch(`${API_BASE}${path}`, {
        ...init,
        headers,
        credentials: 'omit',
        cache: 'no-store',
      });
    } catch {
      return undefined;
    }
  }
  async function outcomeOf<T>(res: Response): Promise<Result<T>> {
    const outcome = (await res.json().catch(() => ({
      ok: false,
      errors: [{ code: `HTTP_${res.status}` }],
      warnings: [],
    }))) as Outcome<T>;
    const code = outcome.errors[0]?.code;
    if (res.status === 401 && code === 'CONSOLE_TOKEN') deps.events?.onConsoleTokenRefused?.();
    if (res.status === 401 && code === 'SIGN_IN') deps.events?.onSignedOut?.();
    return { status: res.status, outcome };
  }
  return {
    async get<T>(path: string) {
      const res = await request(path, { method: 'GET' });
      return res ? outcomeOf<T>(res) : unreachable<T>();
    },
    async post<T>(path: string, body: unknown) {
      const res = await request(path, { method: 'POST', body: JSON.stringify(body) });
      return res ? outcomeOf<T>(res) : unreachable<T>();
    },
    async blob(path: string) {
      const res = await request(path, { method: 'GET' });
      if (!res) return { status: 0, outcome: unreachable<never>().outcome };
      if (!res.ok) return { status: res.status, outcome: (await outcomeOf<never>(res)).outcome };
      return { status: res.status, blob: await res.blob() };
    },
  };
}
