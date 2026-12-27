// `/c/:course/u/:unit/text` (contracts/console-ui.md): text review, pass 1 (US1).
import { useLocalSearchParams } from 'expo-router';
import { TextReview } from '../../../../../src/review/text/TextReview.tsx';

export default function TextReviewRoute() {
  const { course, unit } = useLocalSearchParams<{ course: string; unit: string }>();
  return <TextReview courseId={String(course)} unitId={String(unit)} />;
}
