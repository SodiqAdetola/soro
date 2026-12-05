// T280: "Report a problem" in the feedback panel, once an exercise is answered (FR-098; decided
// 2026-12-05). The sheet shows exactly what will be sent, the typed answer included, and says that
// a sent report can't be linked to the learner. Cancel sends nothing; at the daily limit nothing is
// queued; the attempt is never changed.
import { fireEvent, screen, within } from '@testing-library/react-native';
import { LessonRunner } from '../../app/lesson/[lessonId].tsx';
import { reportDay } from '../../src/sync/reports.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { pseudo } from '../helpers/render-rtl.tsx';
import { fixture, installedContent, renderScreen, resumeAt } from '../helpers/screen.tsx';

const mockRouter = { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => ({}) }));

const e03 = fixture.exercises.find((e) => e.exerciseId === 'l1.e03')!; // typeTranslation
const typed = e03.accepted[0]!.text;
type Content = Awaited<ReturnType<typeof installedContent>>;

async function answeredTyped(opts: { locale?: 'qps-rtl'; scheme?: 'dark'; c?: Content } = {}) {
  const c = opts.c ?? (await installedContent());
  await c.db.runAsync("INSERT INTO tips_seen (tip_id, at) VALUES ('tip.u1.start', 'x')");
  await resumeAt(c.db, 'l1', 'l1.e03');
  const s = await renderScreen(<LessonRunner lessonId="l1" />, {
    ...c,
    ...(opts.locale ? { locale: opts.locale } : {}),
    ...(opts.scheme ? { scheme: opts.scheme } : {}),
  });
  const check = opts.locale ? pseudo('Check') : 'Check';
  await screen.findByRole('button', { name: check });
  expect(screen.queryByTestId('feedback-report')).toBeNull(); // not before answering
  await fireEvent.changeText(
    screen.getByLabelText(opts.locale ? pseudo('Your answer') : 'Your answer'),
    typed,
  );
  await fireEvent.press(screen.getByRole('button', { name: check }));
  await screen.findByTestId('feedback-report');
  return { c, s };
}
const outbox = (c: Content) =>
  c.db.getAllAsync<{ payload: string | null }>('SELECT payload FROM report_outbox');

describe('Report a problem (T280)', () => {
  it('shows exactly what will be sent, typed answer included, and queues that', async () => {
    const { c, s } = await answeredTyped();
    const attempt = await c.db.getFirstAsync('SELECT state FROM attempts');
    await fireEvent.press(screen.getByTestId('feedback-report'));
    const sheet = await screen.findByTestId('report-sheet');
    expect(within(sheet).getByText(/can't be linked to you/)).toBeTruthy();
    expect(
      within(sheet).queryByRole('button', { name: 'Send report' })!.props.accessibilityState
        .disabled,
    ).toBe(true);
    await fireEvent.press(within(sheet).getByTestId('report-reason-correctRejected'));
    const preview = within(sheet).getByTestId('report-preview');
    expect(within(preview).getByText('A correct answer was marked wrong')).toBeTruthy();
    // A friendly lesson label on screen; the lesson ID stays in the payload.
    expect(within(preview).getByText('Unit 1 · Lesson 1')).toBeTruthy();
    expect(within(preview).queryByText('l1')).toBeNull();
    expect(within(preview).getByTestId('report-answer').props.children).toBe(
      typed.normalize('NFC'),
    );
    expectAccessible(s);
    await fireEvent.press(within(sheet).getByRole('button', { name: 'Send report' }));
    expect(await screen.findByTestId('report-saved')).toBeTruthy();
    const [row] = await outbox(c);
    expect(JSON.parse(row!.payload!)).toMatchObject({
      courseId: fixture.course.courseId,
      lessonId: 'l1',
      exerciseId: 'l1.e03',
      itemIds: e03.dependsOnItemIds,
      reason: 'correctRejected',
      typedAnswer: typed.normalize('NFC'),
    });
    // The attempt is unchanged by reporting.
    expect(await c.db.getFirstAsync('SELECT state FROM attempts')).toEqual(attempt);
  });

  it('cancel sends nothing', async () => {
    const { c } = await answeredTyped();
    await fireEvent.press(screen.getByTestId('feedback-report'));
    const sheet = await screen.findByTestId('report-sheet');
    await fireEvent.press(within(sheet).getByTestId('report-reason-other'));
    await fireEvent.press(within(sheet).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('report-sheet')).toBeNull();
    expect(await outbox(c)).toEqual([]);
  });

  it('at the daily limit says so and queues nothing', async () => {
    const c = await installedContent();
    for (let i = 0; i < 20; i++) {
      await c.db.runAsync(
        'INSERT INTO report_outbox (report_id, payload, day) VALUES (?, NULL, ?)',
        `r${i}`,
        reportDay(),
      );
    }
    await answeredTyped({ c });
    await fireEvent.press(screen.getByTestId('feedback-report'));
    expect(await screen.findByTestId('report-limit')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Send report' })).toBeNull();
    expect((await outbox(c)).length).toBe(20);
  });

  it('renders in the dark theme and right to left', async () => {
    await answeredTyped({ scheme: 'dark' });
    await fireEvent.press(screen.getByTestId('feedback-report'));
    expect(await screen.findByTestId('report-sheet')).toBeTruthy();
    await screen.unmount();
    await answeredTyped({ locale: 'qps-rtl' });
    await fireEvent.press(screen.getByTestId('feedback-report'));
    expect(await screen.findByText(pseudo('What is wrong?'))).toBeTruthy();
  });
});
