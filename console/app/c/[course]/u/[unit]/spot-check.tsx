// `/c/:course/u/:unit/spot-check` (contracts/console-ui.md): a unit's spot check (US5).
import { useLocalSearchParams } from 'expo-router';
import { SpotCheck } from '../../../../../src/review/spot-check/SpotCheck.tsx';
import { UnitScreen } from '../../../../../src/unit/UnitSteps.tsx';

export default function SpotCheckRoute() {
  const { course, unit } = useLocalSearchParams<{ course: string; unit: string }>();
  const at = { courseId: String(course), unitId: String(unit) };
  return (
    <UnitScreen {...at} here="spot">
      <SpotCheck {...at} />
    </UnitScreen>
  );
}
