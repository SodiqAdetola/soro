// `/c/:course/u/:unit/spot-check` (contracts/console-ui.md): a unit's spot check (US5).
import { useLocalSearchParams } from 'expo-router';
import { SpotCheck } from '../../../../../src/review/spot-check/SpotCheck.tsx';

export default function SpotCheckRoute() {
  const { course, unit } = useLocalSearchParams<{ course: string; unit: string }>();
  return <SpotCheck courseId={String(course)} unitId={String(unit)} />;
}
