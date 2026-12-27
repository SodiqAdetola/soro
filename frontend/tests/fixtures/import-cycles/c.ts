// Imports from b for types only, so there is no runtime cycle through c.
import { type b } from './b.ts';

export type C = number;
export type B = typeof b;
