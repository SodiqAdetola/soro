// R-06 spike (T069): resumable Range downloads from Supabase Storage, killed at about 50%.
//
// Against the LOCAL Supabase stack (`supabase start` in backend/, with Storage running). It:
//   1. uploads a 3 MB random file to the private `packs` bucket (0005_content.sql);
//   2. signs a short-lived URL for it, as the pack-download-url Edge Function does;
//   3. checks how Storage answers Range requests (206 + Content-Range, open-ended, past the end);
//   4. runs download.mjs and SIGKILLs it once the staging file passes 50%, then relaunches it;
//   5. checks the bytes received across both runs equal the file size (nothing re-fetched,
//      SC-020) and the SHA-256 matches.
//
// usage: node run.mjs   (from this directory; reads the local keys with `supabase status`)
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const status = JSON.parse(
  execFileSync('supabase', ['status', '-o', 'json'], { cwd: '../../backend' }).toString(),
);
const API = status.API_URL;
const KEY = status.SERVICE_ROLE_KEY;
const SIZE = 3 * 1024 * 1024;
const CHUNK = 64 * 1024;
const objectPath = `spike-r06/pack@1/media/${Date.now()}.bin`;
const auth = { Authorization: `Bearer ${KEY}`, apikey: KEY };
const results = {};

// 1. Upload.
const body = randomBytes(SIZE);
const sha = createHash('sha256').update(body).digest('hex');
const up = await fetch(`${API}/storage/v1/object/packs/${objectPath}`, {
  method: 'POST',
  headers: { ...auth, 'content-type': 'application/octet-stream' },
  body,
});
if (!up.ok) throw new Error(`upload failed: ${up.status} ${await up.text()}`);

// 2. Sign (TTL as in the Edge Function).
const sign = await fetch(`${API}/storage/v1/object/sign/packs/${objectPath}`, {
  method: 'POST',
  headers: { ...auth, 'content-type': 'application/json' },
  body: JSON.stringify({ expiresIn: 300 }),
});
const { signedURL } = await sign.json();
const url = `${API}/storage/v1${signedURL}`;

// 3. Range behaviour.
const probe = async (range) => {
  const r = await fetch(url, { headers: range ? { Range: range } : {} });
  const b = new Uint8Array(await r.arrayBuffer());
  return {
    status: r.status,
    contentRange: r.headers.get('content-range'),
    acceptRanges: r.headers.get('accept-ranges'),
    bytes: b.length,
  };
};
results.full = await probe();
results.first100 = await probe('bytes=0-99');
results.openEnded = await probe(`bytes=${SIZE - 10}-`);
results.pastEnd = await probe(`bytes=${SIZE}-`);

// 4. Download, kill at ~50%, resume.
const dir = mkdtempSync(join(tmpdir(), 'r06-'));
const staging = join(dir, 'big.bin.part');
const run = (killAt) =>
  new Promise((resolve) => {
    const child = spawn('node', ['download.mjs', url, staging, String(SIZE), String(CHUNK)]);
    let received = 0;
    let killed = false;
    let buf = '';
    child.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const msg = JSON.parse(buf.slice(0, i));
        buf = buf.slice(i + 1);
        if (msg.received) received += msg.received;
        if (killAt && !killed && msg.offset >= killAt) {
          killed = true;
          child.kill('SIGKILL');
        }
      }
    });
    child.on('exit', (code, signal) => resolve({ received, code, signal }));
  });

const first = await run(SIZE / 2);
const sizeAfterKill = statSync(staging).size;
const second = await run(0);
const finalBytes = readFileSync(staging);
results.kill = {
  firstRun: first,
  sizeAfterKill,
  secondRun: second,
  totalReceived: first.received + second.received,
  fileSize: SIZE,
  refetchedBytes: first.received + second.received - SIZE,
  sha256Matches: createHash('sha256').update(finalBytes).digest('hex') === sha,
};

// Clean up.
rmSync(dir, { recursive: true, force: true });
await fetch(`${API}/storage/v1/object/packs`, {
  method: 'DELETE',
  headers: { ...auth, 'content-type': 'application/json' },
  body: JSON.stringify({ prefixes: [objectPath] }),
});

console.log(JSON.stringify(results, null, 2));
const ok =
  results.first100.status === 206 &&
  results.openEnded.status === 206 &&
  results.kill.firstRun.signal === 'SIGKILL' &&
  results.kill.refetchedBytes === 0 &&
  results.kill.sha256Matches;
console.log(ok ? 'R-06 local: PASS' : 'R-06 local: FAIL');
process.exit(ok ? 0 : 1);
