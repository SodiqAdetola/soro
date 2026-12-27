// No runtime import cycles anywhere in the app (src/ and app/). A cycle lets a module be used
// before it has finished loading, and the order depends on which module the device loads first.
// Metro warns about these ("Require cycle"); this test fails on them instead.
import path from 'node:path';
import { importCycles } from '../helpers/import-graph.ts';

const frontend = path.resolve(__dirname, '../..');

describe('runtime import cycles', () => {
  it('there are none in src/ and app/', () => {
    expect(importCycles(frontend, ['src', 'app'])).toEqual([]);
  });

  it('the finder reports a cycle and ignores type-only imports', () => {
    const fixture = path.join(__dirname, '../fixtures/import-cycles');
    expect(importCycles(fixture, ['.'])).toEqual([['a.ts', 'b.ts']]);
  });
});
