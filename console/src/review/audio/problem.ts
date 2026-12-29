// What a check found in a clip, in plain words (added 2026-12-29; data-model.md `AudioReviewEntry`).
// The check's own name and message mean nothing to a reviewer ("schema", "sha256:
// mediaFieldRequired"), so each known check has a sentence; one this file does not know is named,
// with what it said.
import type { ClipFlag } from '../../gateway/types.ts';
import type { useConsoleT } from '../../i18n/index.ts';

export function problemText(flag: ClipFlag, t: ReturnType<typeof useConsoleT>): string {
  const details = flag.details.join('; ');
  if (flag.verdict === 'error') {
    return t('console.audio.problem.notRun', { checkId: flag.checkId, details });
  }
  switch (flag.checkId) {
    case 'schema': {
      const missingFile = /^(sha256|bytes): mediaFieldRequired$/;
      return flag.details.length && flag.details.every((d) => missingFile.test(d))
        ? t('console.audio.problem.fileRecord')
        : t('console.audio.problem.record', { details });
    }
    case 'nfc':
      return t('console.audio.problem.nfc');
    case 'marks':
      return t('console.audio.problem.marks', { details });
    case 'lexicon':
      return t('console.audio.problem.lexicon', { details });
    default:
      return t('console.audio.problem.other', { checkId: flag.checkId, details });
  }
}
