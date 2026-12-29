// One lesson in the course preview (spec 002 T090; US8; FR-031, FR-032): the learner app's own
// lesson runner, on the preview's ports (ports.ts), so the exercises, their order and the verdicts
// are the app's, and nothing is recorded.
import { LessonRunner, type LessonFinish } from '@soro/frontend/lesson/runner';
import { Button, InfoCard } from '@soro/frontend/ui';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useConsoleT } from '../i18n/index.ts';
import { previewPorts } from './ports.ts';

const METRICS = {
  frame: { x: 0, y: 0, width: 1280, height: 800 },
  insets: { top: 0, bottom: 0, left: 0, right: 0 },
};

export function PreviewLesson({
  courseId,
  lessonId,
  onBack,
  createObjectURL,
}: {
  courseId: string;
  lessonId: string;
  onBack: () => void;
  createObjectURL?: (b: Blob) => string;
}) {
  const t = useConsoleT();
  const { review } = useAuth();
  const ports = useMemo(
    () => previewPorts(review, courseId, createObjectURL ? { createObjectURL } : {}),
    [review, courseId, createObjectURL],
  );
  useEffect(() => () => ports.dispose(), [ports]);
  const [finished, setFinished] = useState<LessonFinish>();
  const navigation = useMemo(
    () => ({ onFinish: setFinished, onClose: onBack, onToDownloads: onBack }),
    [onBack],
  );
  if (finished) {
    return (
      <View role="status">
        <InfoCard
          title={
            finished.kind === 'complete'
              ? t('console.preview.finished', { answered: finished.answered })
              : t('console.preview.jumpFinished', { result: finished.outcome.result })
          }
        >
          <Button label={t('console.preview.back')} onPress={onBack} />
        </InfoCard>
      </View>
    );
  }
  return (
    <SafeAreaProvider initialMetrics={METRICS}>
      <View style={{ minHeight: 640, maxWidth: 480, width: '100%', alignSelf: 'center' }}>
        <LessonRunner lessonId={lessonId} ports={ports} navigation={navigation} />
      </View>
    </SafeAreaProvider>
  );
}
