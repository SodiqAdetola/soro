// Task routing from configuration (contracts/ai-interface.md "Routing"; research A14, A17).
// `ai/config/routing.json` holds the default task → {provider, model}; a language bundle's
// `ai-routing.json` overrides it per task for that language. Swapping a provider is a
// configuration change plus an eval run; no code names a language or picks a provider.
import { TASKS, type TaskRegistry } from './tasks.ts';

export type Route = { provider: string; model: string; zeroRetention?: boolean };
export type RoutingConfig = { tasks: Record<string, Route> };

export type RouteResult = { ok: true; route: Route } | { ok: false; error: 'UNROUTED' };

export class RoutingError extends Error {}

export type Router = { resolve(task: string, languageCode: string): RouteResult };

export function createRouter(opts: {
  defaults: RoutingConfig;
  /** Per language code: the bundle's `ai-routing.json` `tasks`. */
  overrides: Readonly<Record<string, Readonly<Record<string, Route>>>>;
  /** Registered provider adapter names. */
  providers: readonly string[];
  tasks?: TaskRegistry;
}): Router {
  const tasks: TaskRegistry = opts.tasks ?? TASKS;
  const registered = new Set(opts.providers);
  const check = (where: string, task: string, route: Route) => {
    if (!registered.has(route.provider)) {
      throw new RoutingError(`${where}: unregistered provider "${route.provider}" for ${task}`);
    }
    const spec = Object.hasOwn(tasks, task) ? (tasks as TaskRegistry)[task] : undefined;
    if (spec?.requiresZeroRetention && route.zeroRetention !== true) {
      throw new RoutingError(`${where}: ${task} needs a provider with zeroRetention: true`);
    }
  };
  for (const [task, route] of Object.entries(opts.defaults.tasks)) check('defaults', task, route);
  for (const [lang, routes] of Object.entries(opts.overrides)) {
    for (const [task, route] of Object.entries(routes)) check(`overrides[${lang}]`, task, route);
  }
  return {
    resolve(task, languageCode) {
      const lang = Object.hasOwn(opts.overrides, languageCode)
        ? opts.overrides[languageCode]
        : undefined;
      const route =
        (lang && Object.hasOwn(lang, task) ? lang[task] : undefined) ??
        (Object.hasOwn(opts.defaults.tasks, task) ? opts.defaults.tasks[task] : undefined);
      return route ? { ok: true, route: { ...route } } : { ok: false, error: 'UNROUTED' };
    },
  };
}
