// Spec 002 T090 (US8; FR-031, FR-032): the preview plays a lesson on the learner app's own runner:
// the same answers get the same verdicts as in the app's runner tests
// (frontend/tests/lesson/runner.test.tsx), and nothing is written: no POST of any kind.
import { createLessonSession } from '@soro/engine';
import { LessonRunner } from '@soro/frontend/lesson/runner';
import { ThemeProvider } from '@soro/frontend/theme';
import { fireEvent, render, screen } from '@testing-library/react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '../src/auth/AuthProvider.tsx';
import { ConsoleI18nProvider } from '../src/i18n/index.ts';
import { previewPorts } from '../src/preview/ports.ts';
import { COURSE_ID, exercises, packLesson, previewRoutes } from './fixture-course.ts';
import { CONFIG, fakeAuthClient, fakeBridge, ok, REVIEWER, withConsoleToken } from './helpers.tsx';

const METRICS = {
  frame: { x: 0, y: 0, width: 1280, height: 800 },
  insets: { top: 0, bottom: 0, left: 0, right: 0 },
};
let ports: ReturnType<typeof previewPorts> | undefined;

function Runner({ at }: { at: string }) {
  const { review, state } = useAuth();
  if (state.kind !== 'signedIn') return null;
  if (!ports) {
    ports = previewPorts(review, COURSE_ID, {
      createObjectURL: (b) => `blob:${(b as unknown as { tag: string }).tag}`,
    });
    const p = packLesson('l1');
    let s = createLessonSession(p.lesson, p.exercises);
    for (const id of p.lesson.exerciseIds.slice(0, p.lesson.exerciseIds.indexOf(at)))
      s = s.submit(id, 'correct');
    void ports.attempts.saveAttempt('l1', { session: s.serialize(), answers: [] });
  }
  return (
    <LessonRunner
      lessonId="l1"
      ports={ports}
      navigation={{ onFinish: () => {}, onClose: () => {}, onToDownloads: () => {} }}
    />
  );
}

function show(at: string) {
  withConsoleToken();
  const bridge = fakeBridge({
    'GET /config': CONFIG,
    'GET /session': ok(REVIEWER),
    ...previewRoutes(),
  });
  render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <ThemeProvider>
        <ConsoleI18nProvider>
          <AuthProvider deps={{ fetch: bridge.fetch, makeAuthClient: () => fakeAuthClient() }}>
            <Runner at={at} />
          </AuthProvider>
        </ConsoleI18nProvider>
      </ThemeProvider>
    </SafeAreaProvider>,
  );
  return bridge;
}

beforeEach(() => {
  window.sessionStorage.clear();
  ports = undefined;
});

describe('preview verdicts are the app’s', () => {
  it('a typed answer missing its marks is accepted, with the teaching note', async () => {
    const bridge = show('l1.e03');
    const e03 = exercises.find((e) => e.exerciseId === 'l1.e03')!;
    const bare = e03.accepted[0]!.text.normalize('NFD').replace(/\p{M}/gu, '');
    fireEvent.change(await screen.findByLabelText('Your answer', {}, { timeout: 10_000 }), {
      target: { value: bare },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Written with its marks:')).toBeTruthy();
    expect(bridge.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('a wrong answer is not accepted, and comes back at the end', async () => {
    const bridge = show('l1.e03');
    fireEvent.change(await screen.findByLabelText('Your answer', {}, { timeout: 10_000 }), {
      target: { value: 'zzz' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Not quite')).toBeTruthy();
    const saved = (await ports!.attempts.loadAttempt('l1'))!.session as { queue: string[] };
    expect(saved.queue.at(-1)).toBe('l1.e03');
    expect(bridge.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });
});
