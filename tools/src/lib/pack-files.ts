// Reads a pack directory into the `files` map that verifyPack takes (paths use `/`).
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

export function readPackDir(dir: string): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  const walk = (rel: string) => {
    for (const entry of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile())
        files.set(child, new Uint8Array(readFileSync(path.join(dir, child))));
    }
  };
  walk('');
  return files;
}
