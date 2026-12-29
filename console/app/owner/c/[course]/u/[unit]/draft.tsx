// `/owner/c/:course/u/:unit/draft` (contracts/console-ui.md): draft and voice a unit, with the
// cost shown first (US4), as the unit's ordered steps. `?step=items|sentences|voice|redo` opens on
// that step when it can start (else the unit's next step); `?again=items|sentences` opens the
// "Draft again" warning of a finished step; `?run=redo` is the older link for redo.
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../../../../../src/auth/AuthProvider.tsx';
import type { Issue } from '../../../../../../src/gateway/bridge.ts';
import { DraftRun } from '../../../../../../src/owner/draft/DraftRun.tsx';
import { UnitScreen } from '../../../../../../src/unit/UnitSteps.tsx';
import { ErrorState, Loading } from '../../../../../../src/ui/states.tsx';

export default function DraftRoute() {
  const { course, unit, run, step, again } = useLocalSearchParams<{
    course: string;
    unit: string;
    run?: string;
    step?: string;
    again?: string;
  }>();
  const { review } = useAuth();
  const [hasAudio, setHasAudio] = useState<boolean>();
  const [errors, setErrors] = useState<Issue[]>();
  // Courses that could not be read are an error, never "this language has no voice".
  const load = useCallback(async () => {
    setErrors(undefined);
    const { outcome } = await review.courses();
    if (!outcome.ok || !outcome.data) return setErrors(outcome.errors);
    const found = outcome.data.find((c) => c.courseId === course);
    if (!found) return setErrors([{ code: 'COURSE_NOT_FOUND', message: String(course) }]);
    setHasAudio(found.hasAudio !== false);
  }, [review, course]);
  useEffect(() => void load(), [load]);
  if (errors) return <ErrorState errors={errors} onRetry={() => void load()} />;
  if (hasAudio === undefined) return <Loading />;
  return (
    <UnitScreen courseId={String(course)} unitId={String(unit)} here="draft">
      <DraftRun
        courseId={String(course)}
        unitId={String(unit)}
        hasAudio={hasAudio}
        {...(again ? { askAgain: String(again) } : {})}
        {...(step ? { initialStep: String(step) } : run === 'redo' ? { initialStep: 'redo' } : {})}
      />
    </UnitScreen>
  );
}
