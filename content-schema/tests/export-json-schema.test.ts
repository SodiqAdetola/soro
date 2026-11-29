// T019: the JSON Schema export writes one valid JSON Schema per content schema.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { SCHEMAS, exportJsonSchemas } from '../scripts/export-json-schema.ts';

const dir = mkdtempSync(path.join(tmpdir(), 'soro-schemas-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('exportJsonSchemas', () => {
  it('writes a JSON Schema file per schema', () => {
    const files = exportJsonSchemas(dir);
    expect(files).toHaveLength(Object.keys(SCHEMAS).length);
    for (const f of files) {
      const json = JSON.parse(readFileSync(f, 'utf8'));
      expect(json.$schema).toMatch(/json-schema\.org/);
      expect(['object', 'array']).toContain(json.type);
    }
  });

  it('keeps the approved-only rule for pack items', () => {
    exportJsonSchemas(dir);
    const manifest = JSON.parse(readFileSync(path.join(dir, 'pack-manifest.json'), 'utf8'));
    expect(manifest.properties.items.items.properties.status.const).toBe('approved');
  });
});
