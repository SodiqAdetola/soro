// `/c/:course/u/:unit/audio` (contracts/console-ui.md): audio review, pass 2 (US2).
import { useLocalSearchParams } from 'expo-router';
import { AudioReview } from '../../../../../src/review/audio/AudioReview.tsx';
import { UnitScreen } from '../../../../../src/unit/UnitSteps.tsx';

export default function AudioReviewRoute() {
  const { course, unit } = useLocalSearchParams<{ course: string; unit: string }>();
  const at = { courseId: String(course), unitId: String(unit) };
  return (
    <UnitScreen {...at} here="audio">
      <AudioReview {...at} />
    </UnitScreen>
  );
}
