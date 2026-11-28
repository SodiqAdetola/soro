// Vitest projects for the monorepo (tasks T004). Vitest 4 replaced `vitest.workspace.ts` with
// `test.projects`, so the workspace lives here.
import { defineConfig } from 'vitest/config';

const project = (name: string) => ({
  test: {
    name,
    root: `./${name}`,
    include: ['tests/**/*.test.ts'],
    environment: 'node' as const,
  },
});

export default defineConfig({
  test: {
    projects: ['engine', 'content-schema', 'ai', 'tools'].map(project),
    passWithNoTests: true,
  },
});
