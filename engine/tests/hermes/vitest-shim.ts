// A minimal stand-in for the subset of the Vitest API that engine tests use, so the same test
// files can run inside the Hermes VM (R-04, tasks T010). `run.ts` bundles each test file with
// `vitest` aliased to this module and appends a call to `__runHermesTests()`.
//
// Supported: describe, it/test (+ .each, .skip, .only), expect(...) with .not and the matchers
// below. Anything else throws, so an unsupported matcher fails loudly instead of passing.

declare const print: (...args: unknown[]) => void;

type TestFn = () => unknown;
interface TestCase {
  name: string;
  fn: TestFn;
  skip: boolean;
  only: boolean;
}

const cases: TestCase[] = [];
const suiteStack: string[] = [];

function fullName(name: string): string {
  return [...suiteStack, name].join(' > ');
}

function format(template: string, args: unknown[]): string {
  let i = 0;
  return template.replace(/%[sdifjo]/g, () => {
    const value = args[i++];
    return typeof value === 'string' ? value : JSON.stringify(value);
  });
}

function eachFactory(register: (name: string, fn: TestFn) => void) {
  return (table: readonly unknown[]) => (name: string, fn: (...args: never[]) => unknown) => {
    for (const row of table) {
      const args = Array.isArray(row) ? row : [row];
      register(format(name, args), () => (fn as (...a: unknown[]) => unknown)(...args));
    }
  };
}

function makeIt(flags: { skip: boolean; only: boolean }) {
  return (name: string, fn: TestFn) => {
    cases.push({ name: fullName(name), fn, ...flags });
  };
}

type ItFn = ((name: string, fn: TestFn) => void) & {
  each: ReturnType<typeof eachFactory>;
  skip: (name: string, fn: TestFn) => void;
  only: (name: string, fn: TestFn) => void;
};

const base = makeIt({ skip: false, only: false });
export const it: ItFn = Object.assign(base, {
  each: eachFactory(base),
  skip: makeIt({ skip: true, only: false }),
  only: makeIt({ skip: false, only: true }),
});
export const test = it;

export function describe(name: string, fn: () => void): void {
  suiteStack.push(name);
  try {
    fn();
  } finally {
    suiteStack.pop();
  }
}

// ---- expect --------------------------------------------------------------------------------

function show(value: unknown): string {
  if (typeof value === 'string') {
    const codes = Array.from(
      value,
      (c) => 'U+' + (c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0'),
    ).join(' ');
    return `${JSON.stringify(value)} [${codes}]`;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) =>
    deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  );
}

function matchers(actual: unknown, negate: boolean) {
  const check = (pass: boolean, description: string) => {
    if (pass === negate) {
      throw new Error(`expected ${show(actual)} ${negate ? 'not ' : ''}${description}`);
    }
  };
  return {
    toBe: (expected: unknown) => check(Object.is(actual, expected), `to be ${show(expected)}`),
    toEqual: (expected: unknown) =>
      check(deepEqual(actual, expected), `to equal ${show(expected)}`),
    toStrictEqual: (expected: unknown) =>
      check(deepEqual(actual, expected), `to strictly equal ${show(expected)}`),
    toBeTruthy: () => check(Boolean(actual), 'to be truthy'),
    toBeFalsy: () => check(!actual, 'to be falsy'),
    toBeGreaterThan: (n: number) => check((actual as number) > n, `to be > ${n}`),
    toHaveLength: (n: number) =>
      check((actual as { length: number }).length === n, `to have length ${n}`),
    toThrow: (expected?: unknown) => {
      let threw = false;
      let error: unknown;
      try {
        (actual as () => unknown)();
      } catch (e) {
        threw = true;
        error = e;
      }
      const matches =
        threw &&
        (expected === undefined ||
          (typeof expected === 'function' && error instanceof (expected as new () => unknown)) ||
          (typeof expected === 'string' && String((error as Error)?.message).includes(expected)));
      check(
        matches,
        `to throw${expected ? ' ' + String((expected as { name?: string }).name ?? expected) : ''}`,
      );
    },
  };
}

export function expect(actual: unknown) {
  return Object.assign(matchers(actual, false), { not: matchers(actual, true) });
}

// ---- runner --------------------------------------------------------------------------------

export async function __runHermesTests(file: string): Promise<void> {
  const focused = cases.some((c) => c.only);
  for (const c of cases) {
    if (c.skip || (focused && !c.only)) {
      print(JSON.stringify({ file, name: c.name, status: 'skipped' }));
      continue;
    }
    try {
      await c.fn();
      print(JSON.stringify({ file, name: c.name, status: 'passed' }));
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      print(JSON.stringify({ file, name: c.name, status: 'failed', message }));
    }
  }
  print(JSON.stringify({ file, done: true }));
}
