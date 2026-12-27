// T077: Range requests on signed URLs. Only a 206 that starts exactly where we asked is accepted,
// so a server that ignores Range (200, whole file) can never corrupt a resumed file.
import { backendPackRemote, fetchRange } from '../../src/packs/remote.ts';

const res = (status: number, body: string, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers });

it('accepts a 206 with a matching Content-Range', async () => {
  const f = jest.fn(async () => res(206, 'abc', { 'content-range': 'bytes 10-12/100' }));
  expect(await fetchRange(f, 'https://x/y', 10, 12)).toEqual({
    status: 206,
    bytes: new TextEncoder().encode('abc'),
    total: 100,
  });
  expect(f).toHaveBeenCalledWith('https://x/y', { headers: { Range: 'bytes=10-12' } });
});

it('refuses a 200 (Range ignored) and a range that starts elsewhere', async () => {
  expect(await fetchRange(async () => res(200, 'whole file'), 'u', 10, 12)).toEqual({
    status: 200,
  });
  expect(
    await fetchRange(
      async () => res(206, 'abc', { 'content-range': 'bytes 0-2/100' }),
      'u',
      10,
      12,
    ),
  ).toEqual({ status: 0 });
  expect(await fetchRange(async () => res(416, ''), 'u', 100, 120)).toEqual({ status: 416 });
});

it('asks pack-download-url for exactly the paths it needs', async () => {
  const invoke = jest.fn(async () => ({ urls: { 'manifest.json': 'https://s/1' } }));
  const remote = backendPackRemote({ invoke, rpc: jest.fn() } as never);
  expect(await remote.signUrls({ packId: 'c.u.l', packVersion: 2 }, ['manifest.json'])).toEqual({
    'manifest.json': 'https://s/1',
  });
  expect(invoke).toHaveBeenCalledWith('pack-download-url', {
    packId: 'c.u.l',
    packVersion: 2,
    paths: ['manifest.json'],
  });
});
