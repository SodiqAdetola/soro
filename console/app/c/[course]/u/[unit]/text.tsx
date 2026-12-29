// `/c/:course/u/:unit/text` (contracts/console-ui.md): text review, pass 1 (US1).
import { useLocalSearchParams } from 'expo-router';
import { TextReview } from '../../../../../src/review/text/TextReview.tsx';
import { UnitScreen } from '../../../../../src/unit/UnitSteps.tsx';

export default function TextReviewRoute() {
  const { course, unit } = useLocalSearchParams<{ course: string; unit: string }>();
  const at = { courseId: String(course), unitId: String(unit) };
  return (
    <UnitScreen {...at} here="text">
      <TextReview {...at} />
    </UnitScreen>
  );
}
