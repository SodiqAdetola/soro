// The lesson route (T061): the lesson runner (src/lesson/runner/LessonRunner.tsx) wired to the
// device: SQLite, the installed packs, the network, the microphone and the report outbox
// (app-adapters.ts), and to the app's navigation. A finished lesson opens the completion screen
// with the number of exercises answered (skipped ones are not counted, decided 2026-11-29); a
// jump-ahead test opens its result (FR-102). Closing returns to the course beneath the modal.
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { useDb } from '../../src/db/context.tsx';
import { appLessonPorts } from '../../src/lesson/runner/app-adapters.ts';
import { LessonRunner as Runner } from '../../src/lesson/runner/LessonRunner.tsx';
import type { LessonFinish, LessonNavigation } from '../../src/lesson/runner/ports.ts';
import type { NetworkState } from '../../src/packs/manager.ts';
import { useContentEnv } from '../../src/packs/context.tsx';
import type { Microphone } from '../../src/speech/microphone.ts';
import type { SpeechAdapters } from '../../src/speech/routing.ts';

/** The app's lesson runner (tests inject the network, speech adapters and microphone). */
export function LessonRunner({
  lessonId,
  network,
  speechAdapters,
  microphone,
}: {
  lessonId: string;
  network?: () => Promise<NetworkState>;
  /** The built speech source adapters (tests inject fakes). */
  speechAdapters?: SpeechAdapters;
  microphone?: Microphone;
}) {
  const db = useDb();
  const { store, trustedKeys } = useContentEnv();
  const router = useRouter();
  const ports = useMemo(
    () =>
      appLessonPorts(
        { db, store, trustedKeys },
        {
          ...(network ? { network } : {}),
          speech: {
            ...(speechAdapters ? { adapters: speechAdapters } : {}),
            ...(microphone ? { microphone } : {}),
          },
        },
      ),
    [db, store, trustedKeys, network, speechAdapters, microphone],
  );
  const navigation = useMemo<LessonNavigation>(
    () => ({
      onFinish: (f: LessonFinish) =>
        f.kind === 'jumpAhead'
          ? router.replace({
              pathname: '/lesson/jump-result',
              params: {
                lessonId: f.lessonId,
                result: f.outcome.result,
                correct: String(f.outcome.correct),
                answered: String(f.outcome.answered),
                needed: String(f.outcome.needed),
                units: f.outcome.completedUnits.join(','),
              },
            })
          : router.replace({
              pathname: '/lesson/complete',
              params: { lessonId: f.lessonId, answered: String(f.answered) },
            }),
      onClose: () => router.dismissTo('/course'),
      onToDownloads: () => router.replace('/downloads'),
    }),
    [router],
  );
  return <Runner lessonId={lessonId} ports={ports} navigation={navigation} />;
}

export default function LessonRoute() {
  const { lessonId } = useLocalSearchParams<{ lessonId: string }>();
  return <LessonRunner lessonId={String(lessonId)} />;
}
