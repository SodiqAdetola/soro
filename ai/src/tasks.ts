// The AI task registry (contracts/ai-interface.md "Task registry"; research A14 "Gateway
// policy"; constitution Principle IV). Every task declares who may call it and whether its output
// reaches learners or is in the target language. A task that is both learner-facing and produces
// target-language text is refused unless its output is composed from approved components.
export type Caller = 'tools' | 'gateway';

export type TaskSpec = {
  /** What the task returns: generated text, synthesised audio, or a speech judgement. */
  kind: 'text' | 'tts' | 'speech';
  learnerFacing: boolean;
  producesTargetLanguage: boolean;
  allowedCallers: readonly Caller[];
  composedFromApprovedComponents?: boolean;
  /** The provider must be configured for zero retention and no training (learner audio). */
  requiresZeroRetention?: boolean;
};

export type TaskRegistry = Readonly<Record<string, TaskSpec>>;

export class TaskRegistryError extends Error {}

/** Validates a registry. Throws for a task that would put unapproved AI target-language output in
 * front of learners (Principle IV). */
export function defineTasks<
  T extends Record<string, Omit<TaskSpec, 'kind'> & { kind?: TaskSpec['kind'] }>,
>(tasks: T): { readonly [K in keyof T]: TaskSpec } {
  const out: Record<string, TaskSpec> = {};
  for (const [id, t] of Object.entries(tasks)) {
    if (t.learnerFacing && t.producesTargetLanguage && !t.composedFromApprovedComponents) {
      throw new TaskRegistryError(
        `task "${id}" is learner-facing and produces target-language text: refused (Principle IV)`,
      );
    }
    if (!t.allowedCallers.length) throw new TaskRegistryError(`task "${id}" has no callers`);
    out[id] = { kind: 'text', ...t };
  }
  return out as { readonly [K in keyof T]: TaskSpec };
}

/** The launch tasks. Drafting, checking and text-to-speech are tools-only (the content pipeline);
 * the speech check is the only gateway task, and it produces no target-language output. */
export const TASKS = defineTasks({
  'draft.sentence': {
    learnerFacing: false,
    producesTargetLanguage: true,
    allowedCallers: ['tools'],
  },
  'draft.item': {
    learnerFacing: false,
    producesTargetLanguage: true,
    allowedCallers: ['tools'],
  },
  'draft.alternatives': {
    learnerFacing: false,
    producesTargetLanguage: true,
    allowedCallers: ['tools'],
  },
  'check.toneDiacritics': {
    learnerFacing: false,
    producesTargetLanguage: false,
    allowedCallers: ['tools'],
  },
  'tts.synthesize': {
    kind: 'tts',
    learnerFacing: false,
    producesTargetLanguage: true,
    allowedCallers: ['tools'],
  },
  'speech.check': {
    kind: 'speech',
    learnerFacing: true,
    producesTargetLanguage: false,
    allowedCallers: ['gateway'],
    requiresZeroRetention: true,
  },
});

export type TaskId = keyof typeof TASKS;

/** Tasks no longer in the registry whose locked prompt versions are kept, because a used version is
 * never deleted (ai/prompts/README.md). `draft.distractors` was retired with T259: options come
 * from approved items at generation (FR-092). */
export const RETIRED_TASKS: readonly string[] = ['draft.distractors'];

export function authorizeTask(
  registry: TaskRegistry,
  task: string,
  caller: Caller,
): { ok: true } | { ok: false; error: 'UNKNOWN_TASK' | 'FORBIDDEN' } {
  const spec = Object.hasOwn(registry, task) ? registry[task] : undefined;
  if (!spec) return { ok: false, error: 'UNKNOWN_TASK' };
  if (!spec.allowedCallers.includes(caller)) return { ok: false, error: 'FORBIDDEN' };
  if (caller === 'gateway' && spec.learnerFacing && spec.producesTargetLanguage) {
    if (!spec.composedFromApprovedComponents) return { ok: false, error: 'FORBIDDEN' };
  }
  return { ok: true };
}
