// `/owner/c/:course/release` (contracts/console-ui.md): build, release plan, publish (US9).
import { useLocalSearchParams } from 'expo-router';
import { Release } from '../../../../src/owner/release/Release.tsx';

export default function ReleaseRoute() {
  const { course } = useLocalSearchParams<{ course: string }>();
  return <Release courseId={String(course)} />;
}
