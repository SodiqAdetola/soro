// Where a step of the unit's checklist leads (added 2026-12-29): to what waits there, else to where it
// is made. Undefined where there is nothing to open, or only the maintainer may.
import type { StepId } from '../dashboard/steps.ts';
import { unitPath } from '../dashboard/UnitsTable.tsx';
import type { CheckStep } from './checklist.ts';

export function checkHref(
  courseId: string,
  unitId: string,
  s: CheckStep,
  owner: boolean,
): string | undefined {
  const unit = unitPath(courseId, unitId);
  const course = encodeURIComponent(courseId);
  const draft = (step: StepId) => (owner ? `/owner${unit}/draft?step=${step}` : undefined);
  const review = s.state === 'waiting' && !s.detail.endsWith('.back');
  switch (s.id) {
    case 'items':
    case 'sentences':
      return review ? `${unit}/text` : draft(s.id);
    case 'audio':
      return review ? `${unit}/audio` : draft(s.detail.endsWith('.back') ? 'redo' : 'voice');
    case 'lessons':
      return review ? `${unit}/text` : undefined;
    case 'spot':
      return s.state === 'notYet' ? undefined : `${unit}/spot-check`;
    case 'preview':
      return s.state === 'notYet' ? undefined : `/c/${course}/preview`;
    case 'release':
      return owner && s.state !== 'notYet' ? `/owner/c/${course}/release` : undefined;
  }
}
