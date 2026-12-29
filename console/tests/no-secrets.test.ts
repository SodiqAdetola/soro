// Spec 002 T097 (SC-004; FR-004): the console's static export holds no provider key, no
// service-role key and no path from the machine that built it. Runs on console/dist when it exists;
// the CI console job builds first and requires it (SORO_REQUIRE_DIST=1).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const dist = path.resolve(__dirname, '../dist');
const repo = path.resolve(__dirname, '../..');
const files = existsSync(dist)
  ? readdirSync(dist, { recursive: true })
      .map(String)
      .filter((f) => /\.(js|html|json|css|map)$/.test(f))
  : [];
const run = files.length || process.env.SORO_REQUIRE_DIST === '1' ? it : it.skip;

describe('no secrets in the static export (SC-004)', () => {
  run('has no provider key, service-role key or local path', () => {
    expect(files.length).toBeGreaterThan(0);
    const offenders = files.flatMap((f) => {
      const text = readFileSync(path.join(dist, f), 'utf8');
      return [
        /AIza[0-9A-Za-z_-]{30,}/.test(text) ? `${f}: provider key` : '',
        // Secret values, not the names libraries mention: a secret key's body, a service-role
        // JWT (its payload carries "service_role", base64 c2VydmljZV9yb2xl), or the key's env name.
        /sb_secret_[A-Za-z0-9_-]{8,}|c2VydmljZV9yb2xl|GEMINI_API_KEY/.test(text)
          ? `${f}: secret`
          : '',
        text.includes(repo) ? `${f}: repository path` : '',
        text.includes(homedir()) ? `${f}: home path` : '',
      ].filter(Boolean);
    });
    expect(offenders).toEqual([]);
  });
});
