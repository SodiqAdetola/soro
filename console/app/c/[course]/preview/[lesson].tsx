// `/c/:course/preview/:lesson` (contracts/console-ui.md): one lesson, as a learner would play it,
// recording nothing (US8).
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { PreviewLesson } from '../../../../src/preview/PreviewLesson.tsx';

export default function PreviewLessonRoute() {
  const { course, lesson } = useLocalSearchParams<{ course: string; lesson: string }>();
  const router = useRouter();
  const back = useCallback(
    () => router.push(`/c/${encodeURIComponent(String(course))}/preview`),
    [router, course],
  );
  return <PreviewLesson courseId={String(course)} lessonId={String(lesson)} onBack={back} />;
}
