// A runtime cycle for tests/lib/import-cycles.test.ts: a -> b -> a.
import { b } from './b.ts';

export const a = (): number => b() + 1;
