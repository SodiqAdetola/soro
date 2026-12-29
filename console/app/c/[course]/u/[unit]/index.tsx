// `/c/:course/u/:unit` (contracts/console-ui.md): the unit's page, its whole journey as a checklist
// with the next action (added 2026-12-29).
import { useLocalSearchParams } from 'expo-router';
import { UnitOverview } from '../../../../../src/unit/UnitOverview.tsx';

export default function UnitRoute() {
  const { course, unit } = useLocalSearchParams<{ course: string; unit: string }>();
  return <UnitOverview courseId={String(course)} unitId={String(unit)} />;
}
