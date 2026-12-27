// `/c/:course/u/:unit/audio` (contracts/console-ui.md): audio review, pass 2 (US2).
import { useLocalSearchParams } from 'expo-router';
import { AudioReview } from '../../../../../src/review/audio/AudioReview.tsx';

export default function AudioReviewRoute() {
  const { course, unit } = useLocalSearchParams<{ course: string; unit: string }>();
  return <AudioReview courseId={String(course)} unitId={String(unit)} />;
}
