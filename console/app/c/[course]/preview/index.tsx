// `/c/:course/preview` (contracts/console-ui.md): the course preview's lessons (US8).
import { useLocalSearchParams } from 'expo-router';
import { PreviewCourse } from '../../../../src/preview/PreviewCourse.tsx';

export default function PreviewRoute() {
  const { course } = useLocalSearchParams<{ course: string }>();
  return <PreviewCourse courseId={String(course)} />;
}
