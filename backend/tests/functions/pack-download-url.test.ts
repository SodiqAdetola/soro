// T076: the pack-download-url Edge Function (contracts/backend-api.md "Content delivery";
// contracts/lesson-pack.md "Delivery endpoints"). It signs short-lived URLs for the requested
// files of a released pack or course outline. Range support of the signed URLs is checked
// against local Storage by spikes/r06-resumable-download.
import { assertEquals } from '@std/assert';
import {
  createPackDownloadUrl,
  SIGNED_URL_TTL_SECONDS,
  type PackDownloadDeps,
} from '../../supabase/functions/pack-download-url/handler.ts';

const USER = '11111111-1111-4111-8111-111111111111';
const b64url = (o: unknown) =>
  btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const token = (claims: Record<string, unknown>) =>
  `${b64url({ alg: 'HS256' })}.${b64url(claims)}.sig`;
const post = (
  body: unknown,
  claims: Record<string, unknown> | null = { sub: USER, is_anonymous: true },
) =>
  new Request('http://localhost/pack-download-url', {
    method: 'POST',
    headers: claims ? { authorization: `Bearer ${token(claims)}` } : {},
    body: JSON.stringify(body),
  });

function fakeDeps(): PackDownloadDeps & { signed: { paths: string[]; ttl: number }[] } {
  const signed: { paths: string[]; ttl: number }[] = [];
  return {
    signed,
    findPack: async (id, v) =>
      id === 'c1.u1.l1' && v === 2 ? { storagePath: 'c1.u1.l1@2' } : null,
    findOutline: async (c, v) =>
      c === 'c1' && v === '1.2.0' ? { storagePath: 'outlines/c1@1.2.0' } : null,
    signUrls: async (paths, ttl) => {
      signed.push({ paths, ttl });
      return paths.map((p) => `https://storage.example/sign/${p}?token=t`);
    },
  };
}

Deno.test(
  'signs the requested files of a pack, under its storage path, with a short TTL',
  async () => {
    const deps = fakeDeps();
    const res = await createPackDownloadUrl(deps)(
      post({ packId: 'c1.u1.l1', packVersion: 2, paths: ['manifest.json', 'media/ab.mp3'] }),
    );
    assertEquals(res.status, 200);
    assertEquals(await res.json(), {
      urls: {
        'manifest.json': 'https://storage.example/sign/c1.u1.l1@2/manifest.json?token=t',
        'media/ab.mp3': 'https://storage.example/sign/c1.u1.l1@2/media/ab.mp3?token=t',
      },
      expiresInSeconds: SIGNED_URL_TTL_SECONDS,
    });
    assertEquals(deps.signed[0]!.ttl, SIGNED_URL_TTL_SECONDS);
    assertEquals(SIGNED_URL_TTL_SECONDS <= 600, true);
  },
);

Deno.test('signs a course outline (T190)', async () => {
  const res = await createPackDownloadUrl(fakeDeps())(
    post({ courseId: 'c1', courseVersion: '1.2.0', paths: ['outline.json', 'outline.sig'] }),
  );
  assertEquals(res.status, 200);
  assertEquals(Object.keys((await res.json()).urls), ['outline.json', 'outline.sig']);
});

Deno.test('an unknown pack or outline is NOT_FOUND', async () => {
  for (const body of [
    { packId: 'c1.u1.l1', packVersion: 9, paths: ['manifest.json'] },
    { courseId: 'c9', courseVersion: '1.0.0', paths: ['outline.json'] },
  ]) {
    const res = await createPackDownloadUrl(fakeDeps())(post(body));
    assertEquals(res.status, 404);
    assertEquals((await res.json()).error.code, 'NOT_FOUND');
  }
});

Deno.test('paths that could escape the pack directory are rejected', async () => {
  const deps = fakeDeps();
  for (const p of [
    '../c2.u1.l1@1/manifest.json',
    '/etc/passwd',
    'media/../../x',
    '',
    'a\\b',
    'media//x',
  ]) {
    const res = await createPackDownloadUrl(deps)(
      post({ packId: 'c1.u1.l1', packVersion: 2, paths: [p] }),
    );
    assertEquals(res.status, 400, p);
    assertEquals((await res.json()).error.code, 'VALIDATION');
  }
  assertEquals(deps.signed.length, 0);
});

Deno.test('the request shape is validated', async () => {
  for (const body of [
    {},
    { packId: 'c1.u1.l1', packVersion: 2 },
    { packId: 'c1.u1.l1', packVersion: 2, paths: [] },
    { packId: 'c1.u1.l1', packVersion: 0, paths: ['manifest.json'] },
    { packId: 'c1.u1.l1', packVersion: 2, paths: Array.from({ length: 65 }, (_, i) => `f${i}`) },
    { packId: 'c1.u1.l1', packVersion: 2, paths: ['manifest.json'], extra: 1 },
  ]) {
    const res = await createPackDownloadUrl(fakeDeps())(post(body));
    assertEquals(res.status, 400, JSON.stringify(body));
  }
});

Deno.test('a caller without a user token is refused', async () => {
  const res = await createPackDownloadUrl(fakeDeps())(
    post({ packId: 'c1.u1.l1', packVersion: 2, paths: ['manifest.json'] }, null),
  );
  assertEquals(res.status, 401);
  assertEquals((await res.json()).error.code, 'FORBIDDEN');
});
