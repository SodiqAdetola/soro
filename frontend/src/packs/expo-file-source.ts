// PackFileSource, PackStore and the pack manager's StagingStore over expo-file-system (SDK 58
// File/Directory API). Appends go through a FileHandle opened in Append mode, so each downloaded
// chunk is on disk before the next is requested (research "R-06 results").
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import type { StagingStore } from './manager.ts';
import type { PackFileSource } from './reader.ts';
import type { PackStore } from './store.ts';

const join = (dir: string, rel: string) => `${dir.replace(/\/$/, '')}/${rel}`;
const documentsUri = () => new Directory(Paths.document).uri;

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
  documentsUri,
  packDir(name) {
    // Under the documents folder, so its location is recorded relative to it (T302).
    return join(join(documentsUri(), 'packs'), name);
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

const packsRoot = () => new Directory(Paths.document, 'packs');
const stagingRoot = () => new Directory(Paths.document, 'packs', '.staging');

/** Staging under `<document>/packs/.staging/`, on the same volume as installed packs, so moving
 * a finished pack into place is a single rename (contracts/lesson-pack.md rule 4). */
export const expoStagingStore: StagingStore = {
  ...expoPackStore,
  stagingDir(name) {
    return join(stagingRoot().uri, name);
  },
  async stagingNames() {
    const root = stagingRoot();
    return root.exists
      ? root
          .list()
          .filter((e) => e instanceof Directory)
          .map((d) => d.name)
      : [];
  },
  async fileSize(dir, rel) {
    const f = new File(join(dir, rel));
    return f.exists ? (f.size ?? 0) : null;
  },
  async appendFile(dir, rel, bytes) {
    const file = new File(join(dir, rel));
    const parent = file.parentDirectory;
    if (!parent.exists) parent.create({ intermediates: true, idempotent: true });
    if (!file.exists) file.create({ intermediates: true });
    const handle = file.open(FileMode.Append);
    try {
      await handle.writeBytes(bytes);
    } finally {
      handle.close();
    }
  },
  async removeFile(dir, rel) {
    const f = new File(join(dir, rel));
    if (f.exists) f.delete();
  },
  async dirExists(dir) {
    return new Directory(dir).exists;
  },
  async moveDir(from, to) {
    const target = new Directory(to);
    if (target.exists) throw new Error('target exists');
    const root = packsRoot();
    if (!root.exists) root.create({ intermediates: true, idempotent: true });
    await new Directory(from).move(target);
  },
  async freeBytes() {
    try {
      return Paths.availableDiskSpace;
    } catch {
      return null;
    }
  },
};
