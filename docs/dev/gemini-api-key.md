# Gemini API key (text-to-speech T245, text drafting R-12)

The Google text-to-speech adapter (`ai/src/providers/google/tts.ts`) calls the Gemini API with the
designed voices in `content/languages/yo/tts.json`. The Google text adapter
(`ai/src/providers/google/text.ts`, R-12, decided 2026-12-26) uses the same key for drafting and the
R-12 eval (`AI_LIVE=1 pnpm soro eval run yoruba-text-drafting`). It reads the key from `GEMINI_API_KEY` and makes
a call only when `AI_LIVE=1` is also set. The key lives **only in the macOS Keychain on the
maintainer's Mac**: never in this repository, never in `soro-content`, never in a shell profile,
and never in CI (CI runs with `AI_LIVE=0`, and gitleaks fails any committed key).

## 1. Create the key in the soro project

The designed voices belong to the soro Google Cloud project, so the key must come from that project.

1. Open Google AI Studio (aistudio.google.com) signed in with the account that owns the soro
   project, and go to **Get API key** (API keys).
2. **Create API key**, and choose the **soro** Google Cloud project. If it is not listed, use
   **Import project** to add it first.
3. Check that the project is on the **paid tier** (billing linked). On the free tier, Google may use
   requests to improve its products; Soro uses the paid tier only.
4. In the Google Cloud console for soro, **APIs & Services → Credentials**, open the new key and
   set **API restrictions → Restrict key → Generative Language API** only. Leave application
   restrictions off (calls come from a laptop).
5. Copy the key once. Do not paste it into a file, chat or issue.

## 2. Store it in the Keychain

In Terminal (with `-w` last, `security` prompts for the key, so it never reaches your shell
history):

```sh
security add-generic-password -a "$USER" -s soro-gemini-api-key -w
```

## 3. Use it for one command at a time

```sh
GEMINI_API_KEY="$(security find-generic-password -a "$USER" -s soro-gemini-api-key -w)" \
AI_LIVE=1 pnpm soro content synthesize --course yo-from-en --items <ids>
```

The key exists only for that command. Without `AI_LIVE=1` and the key, no live adapter is
registered and nothing is called.

## Spending limits

- **Soro's own cap**: `tts.synthesize` at most $5 per UTC month (`ai/config/budgets.json`), checked
  before every call against an upper-bound estimate and the cost log (`~/.soro/ai-calls.jsonl`);
  it fails closed.
- **Soro's drafting cap**: `draft.item`, `draft.sentence` and `draft.alternatives` together, evals
  included: $5 per UTC month, **$8 in December 2026 only** (decided 2026-12-28), **$15 in January
  2027 only** (the launch drafting month), then $5 a month again from February 2027 (decided
  2026-12-26). It fails closed the same way.
- **Soro's language-check cap**: `check.toneDiacritics` (`soro check language`), $2 per UTC month on
  its own (set 2026-12-29).
- **Google's cap**: the maintainer's spend cap on the soro billing account, which covers Gemini.
- Prices are data in `ai/config/tts-providers.json` and `ai/config/text-providers.json`
  (`gemini-3.8-flash` and the TTS model double on 2027-01-01). Calls are paced under 10 a minute
  per model.

## Rotating or revoking

Delete the key in AI Studio (or the Cloud console), then remove it locally:

```sh
security delete-generic-password -a "$USER" -s soro-gemini-api-key
```
