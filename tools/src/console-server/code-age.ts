// Whether Soro's own code changed on disk after the console started (2026-12-28: a console left open
// across an update refused the updated language files, and only said the action failed). The
// console runs the code it loaded at the start, so it must be started again after an update.
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const SOURCES = ['tools/src', 'content-schema/src', 'engine/src', 'ai/src'];

/** The newest change to a source file under the packages the console runs. */
export function newestSource(repoRoot: string): number {
  let at = 0;
  for (const p of SOURCES) {
    const dir = path.join(repoRoot, p);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
      if (f.endsWith('.ts')) at = Math.max(at, statSync(path.join(dir, f)).mtimeMs);
    }
  }
  return at;
}

/** Called at the start; the function it returns says whether the code is newer now. */
export function codeAge(repoRoot: string): () => boolean {
  const started = newestSource(repoRoot);
  return () => newestSource(repoRoot) > started;
}
