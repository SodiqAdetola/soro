// PackFileSource and PackStore over expo-file-system (SDK 58 File/Directory API).
import { Directory, File, Paths } from 'expo-file-system';
import type { PackFileSource } from './reader.ts';
import type { PackStore } from './store.ts';

const join = (dir: string, rel: string) => `${dir.replace(/\/$/, '')}/${rel}`;

export const expoPackFileSource: PackFileSource = {
  async listFiles(dir) {
    const out: string[] = [];
    const walk = (d: Directory, prefix: string) => {
      for (const entry of d.list()) {
        if (entry instanceof Directory) walk(entry, `${prefix}${entry.name}/`);
        else out.push(`${prefix}${entry.name}`);
      }
    };
    walk(new Directory(dir), '');
    return out;
  },
  async readFile(dir, rel) {
    return new Uint8Array(await new File(join(dir, rel)).arrayBuffer());
  },
};

/** Installed packs live under `<document>/packs/` (data-model.md §3). */
export const expoPackStore: PackStore = {
  ...expoPackFileSource,
  packDir(name) {
    return join(new Directory(Paths.document, 'packs').uri, name);
  },
  async writeFile(dir, rel, bytes) {
    const file = new File(join(dir, rel));
    const parent = file.parentDirectory;
    if (!parent.exists) parent.create({ intermediates: true, idempotent: true });
    if (!file.exists) file.create({ intermediates: true });
    await file.write(bytes);
  },
  async removeDir(dir) {
    const d = new Directory(dir);
    if (d.exists) d.delete();
  },
};
