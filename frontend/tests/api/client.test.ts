// The backend transport: the access token on every call, and the contract's error codes
// (contracts/backend-api.md "Error model"), never server text.
jest.mock('expo-constants', () => ({ expoConfig: { extra: {} } }));
import { BackendError, FUNCTION_REGION, backend, createBackend } from '../../src/api/client.ts';

const config = { url: 'https://b.example', publishableKey: 'pk' };
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

it('calls RPCs and functions with the token and publishable key', async () => {
  const f = jest.fn(async () => json(200, { ok: 1 }));
  const b = createBackend(config, async () => 'tok', f);
  expect(await b.rpc('sync_pull', { since_hlc: null })).toEqual({ ok: 1 });
  expect(await b.invoke('pack-download-url', { a: 1 })).toEqual({ ok: 1 });
  const calls = f.mock.calls as unknown as [string, RequestInit][];
  expect(calls.map((c) => c[0])).toEqual([
    'https://b.example/rest/v1/rpc/sync_pull',
    'https://b.example/functions/v1/pack-download-url',
  ]);
  expect(calls[0]![1].headers).toMatchObject({ apikey: 'pk', authorization: 'Bearer tok' });
  // Edge Functions are pinned to London; RPCs go to the London database anyway.
  expect(FUNCTION_REGION).toBe('eu-west-2');
  expect(calls[1]![1].headers).toMatchObject({ 'x-region': 'eu-west-2' });
  expect(calls[0]![1].headers).not.toHaveProperty('x-region');
});

it('maps errors to contract codes', async () => {
  const fail = (r: Response) =>
    createBackend(
      config,
      async () => 't',
      async () => r,
    ).rpc('x', {});
  await expect(
    fail(json(400, { message: 'VALIDATION', hint: 'errors.backend.VALIDATION' })),
  ).rejects.toEqual(new BackendError('VALIDATION'));
  await expect(fail(json(404, { error: { code: 'NOT_FOUND', messageKey: 'k' } }))).rejects.toEqual(
    new BackendError('NOT_FOUND'),
  );
  await expect(fail(json(500, { message: 'some English' }))).rejects.toEqual(
    new BackendError('NETWORK'),
  );
  const offline = createBackend(
    config,
    async () => 't',
    async () => {
      throw new TypeError('Network request failed');
    },
  );
  await expect(offline.rpc('x', {})).rejects.toEqual(new BackendError('NETWORK'));
});

it('without a session or configuration there is no backend yet', async () => {
  await expect(createBackend(config, async () => null).rpc('x', {})).rejects.toEqual(
    new BackendError('NOT_SIGNED_IN'),
  );
  expect(backend()).toBe('NOT_CONFIGURED');
});
