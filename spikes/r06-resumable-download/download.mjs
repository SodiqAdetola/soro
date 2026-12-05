// R-06 spike (T069): one download process. It resumes from the size of the staging file on disk,
// fetching the rest in Range chunks and appending each chunk as it arrives, exactly as the pack
// manager does (frontend/src/packs/manager.ts). It reports every byte it receives to stdout so
// the runner can count re-fetched bytes, and can be SIGKILLed at any moment.
//
// usage: node download.mjs <signedUrl> <stagingFile> <totalBytes> <chunkBytes>
import { appendFileSync, existsSync, statSync } from 'node:fs';

const [url, file, totalArg, chunkArg] = process.argv.slice(2);
const total = Number(totalArg);
const chunk = Number(chunkArg);

let offset = existsSync(file) ? statSync(file).size : 0;
while (offset < total) {
  const end = Math.min(offset + chunk, total) - 1;
  const res = await fetch(url, { headers: { Range: `bytes=${offset}-${end}` } });
  if (res.status !== 206) {
    console.log(JSON.stringify({ error: 'status', status: res.status }));
    process.exit(2);
  }
  const range = res.headers.get('content-range');
  if (range !== `bytes ${offset}-${end}/${total}`) {
    console.log(JSON.stringify({ error: 'content-range', range }));
    process.exit(3);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  appendFileSync(file, bytes);
  offset += bytes.length;
  console.log(JSON.stringify({ received: bytes.length, offset }));
}
console.log(JSON.stringify({ done: true, offset }));
