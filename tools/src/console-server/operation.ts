// The shape of a bridge operation (spec 002 T025), in a module of its own so the operation
// modules (ops/) and the routing table (routes.ts) can both import it.
import type { z } from 'zod';
import type { FetchFn } from '../lib/backend.ts';
import type { Command, Context, Outcome, Values } from '../lib/command.ts';
import type { Auth, Session } from './auth.ts';
import type { EstimateStore } from './estimates.ts';
import type { BuildStore, JobRunner } from './jobs.ts';
import type { KeyReader } from './keychain.ts';
import type { Saver } from './saver.ts';
import type { ApiResult } from './server.ts';

export type Gateway = 'R' | 'O';

export type Roots = { courses?: string; drafts?: string; cache?: string };

export type BridgeConfig = {
  /** repoRoot and homeDir as the CLI's; env is sanitised by `bridgeEnv`. */
  ctx: Context;
  commands: readonly Command[];
  auth: Auth;
  roots: Roots;
  fetch: FetchFn;
  /** The backend's public address and publishable key, for the console's sign-in. */
  publicConfig: { backendUrl: string; publishableKey: string };
  /** The provider key's source, read only for a confirmed paid job (keychain.ts). */
  keychain?: KeyReader;
  /** Whether Soro's own code changed since the console started (code-age.ts). */
  outdated?: () => boolean;
  /** Milliseconds since the epoch (tests set the clock). */
  now?: () => number;
  /** Saves the content repository after a change; absent, nothing is saved by itself. */
  saver?: Saver;
};

/** The bridge's in-memory state for paid runs (data-model.md §3). */
export type PaidState = {
  estimates: EstimateStore;
  jobs: JobRunner;
  builds: BuildStore;
  keychain: KeyReader;
  now: () => number;
};

export type RunCommand = (
  name: string,
  values: Values,
  extraEnv?: Record<string, string>,
) => Promise<Outcome>;

export type OpArgs<B, Q> = {
  session: Session;
  /** The caller's access token, for commands only; never returned or stored. */
  token: string;
  params: Record<string, string>;
  body: B;
  query: Q;
  run: RunCommand;
  config: BridgeConfig;
  paid: PaidState;
};

export type Operation<B = unknown, Q = unknown> = {
  method: 'GET' | 'POST';
  /** With `:name` segments, e.g. `/courses/:courseId/status`. */
  path: string;
  gateway: Gateway;
  body?: z.ZodType<B>;
  query?: z.ZodType<Q>;
  /** What a successful or partly successful call changes, in a commit message's words, when the
   * content repository is to be saved after it (saver.ts). */
  saves?: string;
  handle(args: OpArgs<B, Q>): Promise<Outcome | ApiResult>;
};

/** Declares an operation with its body and query types inferred from the schemas. */
export const operation = <B = undefined, Q = undefined>(op: Operation<B, Q>) =>
  op as unknown as Operation;
