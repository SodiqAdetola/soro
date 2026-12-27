// `/owner/c/:course/u/:unit/draft` (contracts/console-ui.md): draft and voice a unit, with the
// cost shown first (US4), as the unit's ordered steps. `?step=items|sentences|voice|redo` opens on
// that step when it can start (else the unit's next step); `?run=redo` is the older link for redo.
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useAuth } from '../../../../../../src/auth/AuthProvider.tsx';
import { DraftRun } from '../../../../../../src/owner/draft/DraftRun.tsx';
import { Loading } from '../../../../../../src/ui/states.tsx';

export default function DraftRoute() {
  const { course, unit, run, step } = useLocalSearchParams<{
    course: string;
    unit: string;
    run?: string;
    step?: string;
  }>();
  const { review } = useAuth();
  const [hasAudio, setHasAudio] = useState<boolean>();
  useEffect(() => {
    void review
      .courses()
      .then((r) => setHasAudio(!!r.outcome.data?.find((c) => c.courseId === course)?.hasAudio));
  }, [review, course]);
  if (hasAudio === undefined) return <Loading />;
  return (
    <DraftRun
      courseId={String(course)}
      unitId={String(unit)}
      hasAudio={hasAudio}
      {...(step ? { initialStep: String(step) } : run === 'redo' ? { initialStep: 'redo' } : {})}
    />
  );
}
