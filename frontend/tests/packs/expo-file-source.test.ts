// T047: the expo-file-system adapter lists a pack directory recursively and reads file bytes.
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(u: string) {
      this.uri = u;
    }
    get name() {
      return this.uri.split('/').pop()!;
    }
    async arrayBuffer() {
      return new TextEncoder().encode(`bytes of ${this.uri}`).buffer;
    }
  }
  class Directory {
    uri: string;
    constructor(u: string) {
      this.uri = u;
    }
    get name() {
      return this.uri.replace(/\/$/, '').split('/').pop()!;
    }
    list() {
      if (this.uri === 'file:///packs/p@1') {
        return [
          new File('file:///packs/p@1/manifest.json'),
          new Directory('file:///packs/p@1/media'),
        ];
      }
      if (this.uri === 'file:///packs/p@1/media')
        return [new File('file:///packs/p@1/media/a.webp')];
      return [];
    }
  }
  return { File, Directory };
});

import { expoPackFileSource } from '../../src/packs/expo-file-source.ts';

describe('expoPackFileSource', () => {
  it('lists files recursively with relative paths', async () => {
    expect(await expoPackFileSource.listFiles('file:///packs/p@1')).toEqual([
      'manifest.json',
      'media/a.webp',
    ]);
  });

  it('reads a file as bytes', async () => {
    const bytes = await expoPackFileSource.readFile('file:///packs/p@1/', 'media/a.webp');
    expect(new TextDecoder().decode(bytes)).toBe('bytes of file:///packs/p@1/media/a.webp');
  });
});
