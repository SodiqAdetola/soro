// `/owner/design` (contracts/console-ui.md): spine, plan sections and names list (US7).
import { useEffect, useState } from 'react';
import { useAuth } from '../../src/auth/AuthProvider.tsx';
import { Design } from '../../src/owner/design/Design.tsx';
import { Loading } from '../../src/ui/states.tsx';

export default function DesignRoute() {
  const { review } = useAuth();
  const [courses, setCourses] = useState<string[]>();
  useEffect(() => {
    void review.courses().then((r) => setCourses((r.outcome.data ?? []).map((c) => c.courseId)));
  }, [review]);
  return courses ? <Design courseIds={courses} /> : <Loading />;
}
