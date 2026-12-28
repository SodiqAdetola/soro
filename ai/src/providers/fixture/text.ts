// A recorded-fixture text provider: replays recorded responses and never touches the network.
// Used by tests, by `tools/` fixture runs and by the eval harness's dry runs (research A16).
import type { TextProvider } from '../../client.ts';

export type TextRecording = {
  task: string;
  /** Matches only this exact rendered prompt; omitted, it matches any prompt for the task. */
  prompt?: string;
  /** The raw response text (usually JSON). */
  response: string;
  costUsd?: number;
  /** The answer was cut off at the output limit. */
  truncated?: boolean;
};

export const FIXTURE_PROVIDER = 'fixture';

export function createFixtureTextProvider(
  recordings: readonly TextRecording[],
  name = FIXTURE_PROVIDER,
): TextProvider & { calls: { task: string; model: string; prompt: string }[] } {
  const calls: { task: string; model: string; prompt: string }[] = [];
  const used = new Map<TextRecording, number>();
  return {
    name,
    calls,
    estimateCostUsd: () => 0,
    async complete(req) {
      calls.push({ task: req.task, model: req.model, prompt: req.prompt });
      const candidates = recordings.filter(
        (r) => r.task === req.task && (r.prompt === undefined || r.prompt === req.prompt),
      );
      // Exact-prompt recordings first; repeated calls walk through the matches in order.
      const ordered = [
        ...candidates.filter((r) => r.prompt !== undefined),
        ...candidates.filter((r) => r.prompt === undefined),
      ];
      const next = ordered.find((r) => !used.has(r)) ?? ordered[ordered.length - 1];
      if (!next) throw new Error(`no recording for ${req.task}`);
      used.set(next, (used.get(next) ?? 0) + 1);
      return {
        text: next.response,
        costUsd: next.costUsd ?? 0,
        ...(next.truncated ? { truncated: true } : {}),
      };
    },
  };
}
