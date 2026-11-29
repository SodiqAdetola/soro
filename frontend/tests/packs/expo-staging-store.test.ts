// T077: the expo-file-system StagingStore. Chunks are appended through a FileHandle mockOpened in
// Append mode, sizes are read back for resume, and finishing a pack is one directory move.
const mockFiles = new Map<string, Uint8Array>();
const mockDirs = new Set<string>();
const mockOpened: string[] = [];
const mockMoves: [string, string][] = [];

jest.mock('expo-file-system', () => {
  const norm = (parts: unknown[]) => {
    const joined = parts
      .map((p) => (typeof p === 'string' ? p : (p as { uri: string }).uri))
      .join('/');
    const [scheme, rest] = joined.split('://');
    return `${scheme}://${rest!.replace(/\/+/g, '/').replace(/\/$/, '')}`;
  };
  class File {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = norm(parts);
    }
    get exists() {
      return mockFiles.has(this.uri);
    }
    get size() {
      return mockFiles.get(this.uri)?.length ?? 0;
    }
    get parentDirectory() {
      return new Directory(this.uri.slice(0, this.uri.lastIndexOf('/')));
    }
    create() {
      mockFiles.set(this.uri, new Uint8Array());
    }
    delete() {
      mockFiles.delete(this.uri);
    }
    open(mode: string) {
      mockOpened.push(mode);
      const uri = this.uri;
      return {
        async writeBytes(b: Uint8Array) {
          const old = mockFiles.get(uri) ?? new Uint8Array();
          const next = new Uint8Array(old.length + b.length);
          next.set(old);
          next.set(b, old.length);
          mockFiles.set(uri, next);
        },
        close() {},
      };
    }
  }
  class Directory {
    uri: string;
    constructor(...parts: unknown[]) {
      this.uri = norm(parts);
    }
    get name() {
      return this.uri.split('/').pop()!;
    }
    get exists() {
      return (
        mockDirs.has(this.uri) || [...mockFiles.keys()].some((f) => f.startsWith(`${this.uri}/`))
      );
    }
    create() {
      mockDirs.add(this.uri);
    }
    list() {
      const names = new Set<string>();
      for (const d of [...mockDirs, ...mockFiles.keys()])
        if (d.startsWith(`${this.uri}/`)) names.add(d.slice(this.uri.length + 1).split('/')[0]!);
      return [...names].map((n) => new Directory(`${this.uri}/${n}`));
    }
    async move(to: Directory) {
      mockMoves.push([this.uri, to.uri]);
      for (const [k, v] of [...mockFiles]) {
        if (k.startsWith(`${this.uri}/`)) {
          mockFiles.delete(k);
          mockFiles.set(to.uri + k.slice(this.uri.length), v);
        }
      }
      mockDirs.delete(this.uri);
    }
  }
  return {
    File,
    Directory,
    FileMode: { Append: 'wa' },
    Paths: { document: new Directory('file:///doc'), availableDiskSpace: 123456 },
  };
});

import { expoStagingStore as s } from '../../src/packs/expo-file-source.ts';

const bytes = (t: string) => new TextEncoder().encode(t);

beforeEach(() => {
  mockFiles.clear();
  mockDirs.clear();
  mockOpened.length = 0;
  mockMoves.length = 0;
});

it('appends chunks in Append mode and reports the size for resume', async () => {
  const dir = s.stagingDir('p@1');
  expect(dir).toBe('file:///doc/packs/.staging/p@1');
  expect(await s.fileSize(dir, 'media/a.mp3')).toBeNull();
  await s.appendFile(dir, 'media/a.mp3', bytes('abc'));
  await s.appendFile(dir, 'media/a.mp3', bytes('def'));
  expect(mockOpened).toEqual(['wa', 'wa']);
  expect(await s.fileSize(dir, 'media/a.mp3')).toBe(6);
  expect(new TextDecoder().decode(mockFiles.get(`${dir}/media/a.mp3`))).toBe('abcdef');
});

it('lists staged packs and moves one into place with a single move', async () => {
  await s.appendFile(s.stagingDir('p@1'), 'lesson.json', bytes('{}'));
  expect(await s.stagingNames()).toEqual(['p@1']);
  await s.moveDir(s.stagingDir('p@1'), s.packDir('p@1'));
  expect(mockMoves).toEqual([['file:///doc/packs/.staging/p@1', 'file:///doc/packs/p@1']]);
  expect(await s.dirExists(s.packDir('p@1'))).toBe(true);
  expect(await s.dirExists(s.stagingDir('p@1'))).toBe(false);
});

it('refuses to move onto an existing pack directory', async () => {
  await s.appendFile(s.packDir('p@1'), 'lesson.json', bytes('{}'));
  await s.appendFile(s.stagingDir('p@1'), 'lesson.json', bytes('{}'));
  await expect(s.moveDir(s.stagingDir('p@1'), s.packDir('p@1'))).rejects.toThrow();
});

it('reports free space', async () => {
  expect(await s.freeBytes()).toBe(123456);
});
