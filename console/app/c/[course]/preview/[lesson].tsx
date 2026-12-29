// `/c/:course/preview/:lesson` (contracts/console-ui.md): one lesson, as a learner would play it,
// recording nothing (US8).
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { markPreviewed } from '../../../../src/preview/previewed.ts';
import { PreviewLesson } from '../../../../src/preview/PreviewLesson.tsx';

export default function PreviewLessonRoute() {
  const { course, lesson, unit } = useLocalSearchParams<{
    course: string;
    lesson: string;
    unit?: string;
  }>();
  useEffect(() => {
    if (unit) markPreviewed(String(course), String(unit));
  }, [course, unit]);
  const router = useRouter();
  const back = useCallback(
    () => router.push(`/c/${encodeURIComponent(String(course))}/preview`),
    [router, course],
  );
  return <PreviewLesson courseId={String(course)} lessonId={String(lesson)} onBack={back} />;
}
