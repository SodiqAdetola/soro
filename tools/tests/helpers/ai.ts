// A temporary repository root for `ai/`-backed commands: copies of `ai/config`, `ai/prompts`
// and `content/languages`, plus the fixture courses, so a test can change routing, budgets or a
// bundle without touching the real repository. No network: providers are recorded fixtures.
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { repoRoot } from './bundle.ts';

export function tempRepo(opts: { routing?: unknown; budgets?: unknown } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'soro-ai-'));
  for (const d of ['ai/config', 'ai/prompts', 'content/languages', 'content/fixtures']) {
    cpSync(path.join(repoRoot, d), path.join(root, d), { recursive: true });
  }
  if (opts.routing) {
    writeFileSync(path.join(root, 'ai/config/routing.json'), JSON.stringify(opts.routing));
  }
  if (opts.budgets) {
    writeFileSync(path.join(root, 'ai/config/budgets.json'), JSON.stringify(opts.budgets));
  }
  return root;
}

export function writeAiRouting(root: string, code: string, tasks: Record<string, unknown>) {
  const dir = path.join(root, 'content/languages', code);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, 'ai-routing.json'),
    JSON.stringify({ languageCode: code, tasks }, null, 2),
  );
}

export const budgetsFor = (...tasks: string[]) => ({
  limits: tasks.map((task) => ({ task, period: 'day', limitUsd: 1 })),
});
