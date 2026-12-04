// The `stub` adapter (testOnly; contracts/language-bundle.md). Deterministic and driven by
// `options`: `failContains` and `flagContains` (substrings of the item text) and `score`.
import type { AdapterOutput, ValidateRequest, Validator } from './interface.ts';

export function stubValidator(): Validator {
  return {
    adapter: 'stub',
    version: '1',
    testOnly: true,
    validate(req: ValidateRequest): Promise<AdapterOutput> {
      const text = req.item.text ?? '';
      const has = (k: string) => {
        const v = req.options[k];
        return typeof v === 'string' && v.length > 0 && text.includes(v);
      };
      const verdict = has('failContains') ? 'fail' : has('flagContains') ? 'flag' : 'pass';
      const fixed = req.options.score;
      const score =
        typeof fixed === 'number' ? fixed : verdict === 'pass' ? 1 : verdict === 'flag' ? 0.5 : 0;
      return Promise.resolve({ verdict, score });
    },
  };
}
