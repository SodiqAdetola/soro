// The unit journey's fake providers (spec 002 T128). They answer as the real ones do, from the
// prompt they are given and at the real routes and prices, and fail as control.json says. They
// never touch the network.
import { readFileSync, writeFileSync } from 'node:fs';
import { createFixtureTts, type TextProvider, type TextToSpeech } from '@soro/ai';
import type { FetchFn } from '../../../src/lib/backend.ts';
import { pcm16MonoWav } from '../../../src/lib/carrier-trim.ts';
import { controlFile, ITEMS, stateFile, type Control } from './world.ts';

type State = { drafts: number; noPause: Record<string, number>; voiced: number };
const never = () => new Promise<never>(() => {});

const LETTERS = ['ב', 'כ', 'פ', 'ש', 'מ', 'נ', 'ל', 'ר', 'ת'];
/** An item's form. The third draft on spells the last word differently, as a redraft may. */
export const formOf = (k: number, draft: number) =>
  LETTERS[0]! + LETTERS[k]! + (k === 8 && draft >= 3 ? LETTERS[4]! : LETTERS[k]!);
/** Its meaning says which draft it is from, so a test can tell the drafts apart. */
export const meaningOf = (k: number, draft: number) => `${ITEMS[k]!.gloss}, draft ${draft}`;

/** The unit's sentences: each pairs two items of one lesson, in either order. */
export const SENTENCES = [0, 1, 2].flatMap((lesson) =>
  [
    [0, 1],
    [1, 2],
    [2, 0],
    [1, 0],
    [2, 1],
    [0, 2],
  ].map(([a, b]) => [3 * lesson + a!, 3 * lesson + b!] as const),
);

export function fakeWorld(base: string) {
  const control = () => JSON.parse(readFileSync(controlFile(base), 'utf8')) as Control;
  const setControl = (c: Control) => writeFileSync(controlFile(base), JSON.stringify(c));
  const state = () => JSON.parse(readFileSync(stateFile(base), 'utf8')) as State;
  const setState = (s: State) => writeFileSync(stateFile(base), JSON.stringify(s));

  const text: TextProvider = {
    name: 'google',
    estimateCostUsd: () => 0.25,
    async complete({ task, prompt }) {
      const c = control();
      if (c.text === 'hold') return never();
      const s = state();
      const answer = (v: unknown) => ({ text: JSON.stringify(v), costUsd: 0.02 });
      if (task === 'draft.item') {
        const draft = s.drafts + 1;
        setState({ ...s, drafts: draft });
        return answer({
          items: ITEMS.map((i, k) => ({
            learningItemId: i.id,
            form: formOf(k, draft),
            meaning: meaningOf(k, draft),
            acceptedMeanings: k === 0 ? ['morning, all'] : [],
          })),
        });
      }
      const wanted = Number(/Write (\d+) new/.exec(prompt)?.[1] ?? 5);
      const have = prompt.slice(prompt.indexOf('Sentences this unit already has'));
      const said = ([a, b]: readonly [number, number]) => formOf(a, s.drafts) + formOf(b, s.drafts);
      const inPrompt = (pair: readonly [number, number]) => have.includes(said(pair));
      const sentences = SENTENCES.filter((pair) => !inPrompt(pair))
        .slice(0, wanted)
        .map(([a, b]) => ({
          text: said([a, b]),
          meaning: `${ITEMS[a]!.gloss}, ${ITEMS[b]!.gloss}`,
          learningItemIds: [ITEMS[a]!.id, ITEMS[b]!.id],
        }));
      const whole = answer({ sentences });
      // Only the last batch: the ones after a cut-off answer make up for it.
      const last = SENTENCES.length - sentences.length <= SENTENCES.filter(inPrompt).length;
      if (c.text !== 'cut' || !last) return whole;
      setControl({ ...c, text: 'ok' });
      return { ...whole, text: whole.text.slice(0, whole.text.length * 0.45), truncated: true };
    },
  };

  const RATE = 24000;
  const sound = (level: number, ...parts: [number, boolean][]) =>
    pcm16MonoWav(
      Int16Array.from(
        parts.flatMap(([seconds, loud]) =>
          Array.from({ length: Math.round(seconds * RATE) }, (_, i) =>
            loud ? (i % 2 ? level : -level) : 0,
          ),
        ),
      ),
      RATE,
    );
  const plain = createFixtureTts('google');
  const voice: TextToSpeech = {
    estimateCostUsd: () => 0.003,
    async synthesize(req) {
      const c = control();
      const s = state();
      if (c.voiceHoldAfter !== undefined && s.voiced >= c.voiceHoldAfter) return never();
      const bad = Object.entries(c.noPause ?? {}).find(([t]) => req.text.includes(`${t}.`));
      const noPause = !!bad && (s.noPause[bad[0]] ?? 0) < bad[1];
      setState({
        ...s,
        voiced: s.voiced + 1,
        ...(noPause ? { noPause: { ...s.noPause, [bad[0]]: (s.noPause[bad[0]] ?? 0) + 1 } } : {}),
      });
      const r = await plain.synthesize(req);
      if (!r.ok) return r;
      // Every take sounds a little different, as real ones do.
      const level = 7000 + (s.voiced % 40) * 50;
      const audio = noPause
        ? sound(level, [1.2, true])
        : sound(level, [0.6, true], [0.35, false], [0.4, true]);
      return {
        ...r,
        value: { ...r.value, audio },
        provenance: { ...r.provenance, costUsd: 0.0015 },
      };
    },
  };

  /** The real backend, except a function the test has made unavailable. */
  const fetchFn: FetchFn = (url, init) => {
    const { refuse } = control();
    return refuse && url.endsWith(`/rpc/${refuse}`)
      ? Promise.resolve(new Response(JSON.stringify({ message: 'UNAVAILABLE' }), { status: 503 }))
      : fetch(url, init);
  };
  return { text: { google: text }, voice: { google: voice }, fetchFn };
}
