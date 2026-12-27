import { a } from './a.ts';
import type { C } from './c.ts';

export const b = (): C => (typeof a === 'function' ? 1 : 0);
