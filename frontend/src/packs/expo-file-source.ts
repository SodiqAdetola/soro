// PackFileSource over expo-file-system (SDK 58 File/Directory API).
import { Directory, File } from 'expo-file-system';
import type { PackFileSource } from './reader.ts';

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
