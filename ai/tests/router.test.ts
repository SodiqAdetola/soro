// T124: routing is resolved from configuration (contracts/ai-interface.md "Rules: Routing").
// The defaults come from `ai/config/routing.json`; a language bundle's `ai-routing.json`
// overrides them per task for that language, and may only name registered providers.
import { describe, expect, it } from 'vitest';
import { createRouter, type RoutingConfig } from '../src/router.ts';
import { readFileSync } from 'node:fs';

const defaultRouting = JSON.parse(
  readFileSync(new URL('../config/routing.json', import.meta.url), 'utf8'),
);

const defaults: RoutingConfig = {
  tasks: {
    'draft.sentence': { provider: 'alpha', model: 'a-1' },
    'draft.distractors': { provider: 'alpha', model: 'a-1' },
    'speech.check': { provider: 'beta', model: 'b-1', zeroRetention: true },
  },
};
const providers = ['alpha', 'beta', 'gamma'];

describe('router', () => {
  it('resolves a task from the defaults', () => {
    const r = createRouter({ defaults, overrides: {}, providers });
    expect(r.resolve('draft.sentence', 'xx')).toEqual({
      ok: true,
      route: { provider: 'alpha', model: 'a-1' },
    });
  });

  it("merges a bundle's per-language overrides over the defaults, for that language only", () => {
    const r = createRouter({
      defaults,
      overrides: { xx: { 'draft.sentence': { provider: 'gamma', model: 'g-2' } } },
      providers,
    });
    expect(r.resolve('draft.sentence', 'xx')).toMatchObject({
      ok: true,
      route: { provider: 'gamma', model: 'g-2' },
    });
    // Other tasks in that language keep the default.
    expect(r.resolve('draft.distractors', 'xx')).toMatchObject({ route: { provider: 'alpha' } });
    // Other languages keep the default.
    expect(r.resolve('draft.sentence', 'qq')).toMatchObject({ route: { provider: 'alpha' } });
  });

  it('an override can route a task that has no default', () => {
    const r = createRouter({
      defaults: { tasks: {} },
      overrides: { xx: { 'draft.alternatives': { provider: 'gamma', model: 'g-1' } } },
      providers,
    });
    expect(r.resolve('draft.alternatives', 'xx')).toMatchObject({ ok: true });
    expect(r.resolve('draft.alternatives', 'qq')).toEqual({ ok: false, error: 'UNROUTED' });
  });

  it('fails closed for an unrouted task', () => {
    const r = createRouter({ defaults, overrides: {}, providers });
    expect(r.resolve('check.toneDiacritics', 'xx')).toEqual({ ok: false, error: 'UNROUTED' });
  });

  it('refuses configuration that names an unregistered provider', () => {
    expect(() =>
      createRouter({
        defaults,
        overrides: { xx: { 'draft.sentence': { provider: 'nobody', model: 'n' } } },
        providers,
      }),
    ).toThrow(/unregistered provider "nobody"/);
    expect(() =>
      createRouter({
        defaults: { tasks: { 'draft.sentence': { provider: 'nobody', model: 'n' } } },
        overrides: {},
        providers,
      }),
    ).toThrow(/unregistered provider/);
  });

  it('refuses a route for a zero-retention task without zeroRetention: true', () => {
    expect(() =>
      createRouter({
        defaults: { tasks: { 'speech.check': { provider: 'beta', model: 'b-1' } } },
        overrides: {},
        providers,
      }),
    ).toThrow(/zeroRetention/);
  });

  it('the shipped default routing is valid against the registered providers', () => {
    expect(() =>
      createRouter({
        defaults: defaultRouting as RoutingConfig,
        overrides: {},
        providers: Object.values((defaultRouting as RoutingConfig).tasks).map((r) => r.provider),
      }),
    ).not.toThrow();
  });
});
