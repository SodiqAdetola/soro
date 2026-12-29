// The Google text adapter (R-12, T134; contracts/ai-interface.md "TextGenerator"; decided
// 2026-12-26: Google for text drafting, on the soro project's paid tier). It calls the Gemini API's
// generateContent with the rendered prompt and asks for JSON (`responseMimeType`); the schema is
// enforced by the client, which retries invalid output. A model's `thinkingLevel` is sent when its
// configuration sets one; otherwise thinking is left at its default.
// `tools/` only: neither the app nor the backend calls it.
//
// Cost: input tokens at the input price, and output plus thinking tokens at the output price
// (ai/config/text-providers.json; each price applies from its UTC date). `maxOutputTokens` bounds
// every call, so `estimateCostUsd` (checked against the budget before each call) is an upper
// bound. A billed response is always returned with its cost, even when it was cut off or is not
// JSON, so the budget log counts it; only a call Google did not bill throws.
//
// Calls are spaced to stay under the model's requests a minute (10% wider), and an HTTP 429 is
// retried after the wait Google asks for. The key is sent only in the `x-goog-api-key` header,
// from GEMINI_API_KEY in the environment.
import type { TextProvider } from '../../client.ts';
import { assertLiveAllowed, guardedFetch, type Env, type FetchLike } from '../../network-guard.ts';
import { geminiGenerateContentUrl } from './tts.ts';

/** One model's prices, output bound and rate limit, from ai/config/text-providers.json. */
export type TextModelPricing = {
  /** Sent as `maxOutputTokens` (thinking included) and used for the upper-bound estimate. */
  maxOutputTokens: number;
  /** How much the model thinks before it answers. Thinking uses up `maxOutputTokens` too. */
  thinkingLevel?: 'low' | 'medium' | 'high' | 'xhigh';
  /** The project's limit for this model; calls are spaced 10% wider than 60 s / limit. */
  requestsPerMinute?: number;
  prices: { from: string; inputUsdPerMTok: number; outputUsdPerMTok: number }[];
};

type Price = TextModelPricing['prices'][number];

function priceAt(p: TextModelPricing | undefined, at: Date): Price | undefined {
  if (!p) return undefined;
  return [...p.prices]
    .sort((a, b) => a.from.localeCompare(b.from))
    .filter((x) => Date.parse(`${x.from}T00:00:00Z`) <= at.getTime())
    .at(-1);
}

/** UTF-8 length of `s`: an upper bound on its token count. */
function utf8Bytes(s: string): number {
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    n += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return n;
}

const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : undefined);

type GenerateContentResponse = {
  responseId?: unknown;
  candidates?: {
    finishReason?: unknown;
    content?: { parts?: { text?: unknown; thought?: unknown }[] };
  }[];
  usageMetadata?: {
    promptTokenCount?: unknown;
    candidatesTokenCount?: unknown;
    thoughtsTokenCount?: unknown;
  };
};

const RETRIES_AFTER_429 = 2;

export class GoogleTextError extends Error {
  override name = 'GoogleTextError';
}

export type GoogleText = TextProvider & { readonly name: 'google' };

export function createGoogleText(opts: {
  env: Env;
  fetchFn: FetchLike;
  /** `google.models` from ai/config/text-providers.json. */
  pricing: Readonly<Record<string, TextModelPricing>>;
  now?: () => Date;
  /** Milliseconds, for pacing. */
  clock?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Called with each successful response body (for recording fixtures). */
  onResponse?: (body: unknown) => void;
}): GoogleText {
  const now = opts.now ?? (() => new Date());
  const clock = opts.clock ?? (() => Date.now());
  const sleep =
    opts.sleep ??
    ((ms: number) =>
      new Promise<void>((resolve) => {
        (globalThis as { setTimeout?: (f: () => void, ms: number) => unknown }).setTimeout!(
          resolve,
          ms,
        );
      }));
  const fetch = guardedFetch(opts.env, opts.fetchFn);
  const lastSent = new Map<string, number>();

  async function paced(model: string): Promise<void> {
    const rpm = opts.pricing[model]?.requestsPerMinute;
    const last = lastSent.get(model);
    if (rpm && last !== undefined) {
      const wait = last + Math.ceil(66_000 / rpm) - clock();
      if (wait > 0) await sleep(wait);
    }
    lastSent.set(model, clock());
  }

  const estimate = (model: string, prompt: string): number => {
    const pricing = opts.pricing[model];
    const price = priceAt(pricing, now());
    if (!pricing || !price) return Number.POSITIVE_INFINITY;
    return (
      ((utf8Bytes(prompt) + 64) * price.inputUsdPerMTok +
        pricing.maxOutputTokens * price.outputUsdPerMTok) /
      1e6
    );
  };

  return {
    name: 'google',

    /** An upper bound: one input token per UTF-8 byte plus 64, and the full output allowance.
     * Infinity (refused by the budget) for a model or date with no price. */
    estimateCostUsd: ({ model, prompt }) => estimate(model, prompt),

    async complete({ model, prompt }) {
      const pricing = opts.pricing[model];
      const at = now();
      const price = priceAt(pricing, at);
      if (!pricing || !price) {
        throw new GoogleTextError(`no price for ${model} on ${at.toISOString()}`);
      }
      assertLiveAllowed(opts.env);
      const key = opts.env.GEMINI_API_KEY;
      if (!key) throw new GoogleTextError('GEMINI_API_KEY is not set');
      const body = JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          maxOutputTokens: pricing.maxOutputTokens,
          ...(pricing.thinkingLevel
            ? { thinkingConfig: { thinkingLevel: pricing.thinkingLevel.toUpperCase() } }
            : {}),
        },
      });

      let res;
      for (let attempt = 0; ; attempt++) {
        await paced(model);
        res = await fetch(geminiGenerateContentUrl(model), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
          body,
        });
        if (res.ok) break;
        let message = '';
        try {
          const raw = await res.text();
          try {
            const j = JSON.parse(raw) as { error?: { message?: unknown } };
            message = typeof j.error?.message === 'string' ? j.error.message : raw;
          } catch {
            message = raw;
          }
        } catch {
          // No body.
        }
        if (res.status === 429 && attempt < RETRIES_AFTER_429) {
          const seconds = Number(/retry in (\d+(?:\.\d+)?)\s*s/i.exec(message)?.[1] ?? 59);
          await sleep(Math.ceil(seconds + 1) * 1000);
          continue;
        }
        throw new GoogleTextError(
          `HTTP ${res.status}${message ? `: ${message.slice(0, 300)}` : ''}`,
        );
      }

      let raw: unknown;
      try {
        raw = await res.json();
      } catch {
        // Billed but unreadable: count the upper bound.
        return { text: '', costUsd: estimate(model, prompt) };
      }
      opts.onResponse?.(raw);
      const r = raw as GenerateContentResponse;
      const text = (r.candidates?.[0]?.content?.parts ?? [])
        .filter((p) => p.thought !== true && typeof p.text === 'string')
        .map((p) => p.text as string)
        .join('');
      const u = r.usageMetadata;
      const input = num(u?.promptTokenCount);
      const output = num(u?.candidatesTokenCount);
      const thoughts = num(u?.thoughtsTokenCount) ?? 0;
      const costUsd =
        input === undefined || output === undefined
          ? estimate(model, prompt)
          : (input * price.inputUsdPerMTok + (output + thoughts) * price.outputUsdPerMTok) / 1e6;
      return {
        text,
        costUsd,
        ...(r.candidates?.[0]?.finishReason === 'MAX_TOKENS' ? { truncated: true } : {}),
        ...(typeof r.responseId === 'string' && r.responseId ? { requestId: r.responseId } : {}),
      };
    },
  };
}
