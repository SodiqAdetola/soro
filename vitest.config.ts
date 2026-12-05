// Vitest projects for the monorepo (tasks T004). Vitest 4 replaced `vitest.workspace.ts` with
// `test.projects`, so the workspace lives here.
import { defineConfig } from 'vitest/config';

const project = (name: string) => ({
  test: {
    name,
    root: `./${name}`,
    include: ['tests/**/*.test.ts'],
    environment: 'node' as const,
    // ai/: refuse every network call unless AI_LIVE=1 (contracts/ai-interface.md "Tests").
    ...(name === 'ai' ? { setupFiles: ['./tests/setup.ts'] } : {}),
  },
});

export default defineConfig({
  test: {
    projects: ['engine', 'content-schema', 'ai', 'tools'].map(project),
    passWithNoTests: true,
  },
});
