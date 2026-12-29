// Spec 002 T003: the lesson runner on in-memory fakes of every port (ports.ts), with the synthetic
// language's fixture course. No database, installed packs, network or router: what the runner
// needs comes through its ports, so the review console's preview can drive it (research D2).
import type { Exercise } from '@soro/content-schema';
import { createLessonSession } from '@soro/engine';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { I18nProvider } from '../../src/i18n/index.ts';
import { LessonRunner } from '../../src/lesson/runner/LessonRunner.tsx';
import type { AttemptRecord, LessonNavigation } from '../../src/lesson/runner/ports.ts';
import { UUIDV7 } from '../../src/lib/uuidv7.ts';
import { packLessonContent } from '../helpers/packs.ts';
import { fakePorts, synthetic as fx } from '../helpers/runner-ports.ts';
import { TestShell } from '../helpers/safe-area.tsx';

const l1 = packLessonContent(fx, 'l1');
const byId = new Map(fx.exercises.map((e) => [e.exerciseId, e]));
const items = new Map(fx.items.map((i) => [i.itemId, i]));
const text = (id: string) => items.get(id)?.text ?? '';
const order = l1.lesson.exerciseIds;

/** A saved attempt at l1 with every exercise before `exerciseId` answered correctly. */
function savedAt(exerciseId: string): Record<string, AttemptRecord> {
  let s = createLessonSession(l1.lesson, l1.exercises);
  for (const id of order.slice(0, order.indexOf(exerciseId))) s = s.submit(id, 'correct');
  return { l1: { session: s.serialize(), answers: [] } };
}

function nav(): LessonNavigation & Record<keyof LessonNavigation, jest.Mock> {
  return { onFinish: jest.fn(), onClose: jest.fn(), onToDownloads: jest.fn() };
}

async function show(ports: ReturnType<typeof fakePorts>, navigation = nav(), lessonId = 'l1') {
  await render(
    <TestShell>
      <I18nProvider locale="en">
        <LessonRunner lessonId={lessonId} ports={ports} navigation={navigation} />
      </I18nProvider>
    </TestShell>,
  );
  return navigation;
}

async function answerCorrectly(e: Exercise) {
  const accepted = e.accepted[0]!.text;
  switch (e.type) {
    case 'typeTranslation':
    case 'typeMissingWord':
      await fireEvent.changeText(await screen.findByLabelText('Your answer'), accepted);
      break;
    case 'selectMissingWord':
    case 'chooseTranslation':
      await fireEvent.press(
        await screen.findByTestId(`option-${e.optionItemIds!.find((o) => text(o) === accepted)}`),
      );
      break;
    case 'matchPicture':
      await fireEvent.press(await screen.findByRole('radio', { name: accepted }));
      break;
    default:
      throw new Error(`no driver for ${e.type}`);
  }
  await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
}

const continueOn = async () =>
  fireEvent.press(await screen.findByRole('button', { name: 'Continue' }));

describe('LessonRunner on fake ports (spec 002 T003)', () => {
  it('plays the lesson’s exercises in order', async () => {
    const ports = fakePorts();
    await show(ports);
    for (const id of order.slice(0, 3)) {
      await answerCorrectly(byId.get(id)!);
      await screen.findByTestId('feedback');
      await continueOn();
    }
    expect(ports.attempts.saves.map((s) => s.outcomes?.exerciseId)).toEqual(order.slice(0, 3));
    expect(ports.attempts.saves.at(-1)!.record.session).toMatchObject({
      lessonId: 'l1',
      position: 3,
      answered: order.slice(0, 3),
    });
  });

  it('a missed exercise comes back at the end of the queue (FR-021)', async () => {
    const ports = fakePorts();
    await show(ports);
    const first = byId.get(order[0]!)!;
    expect(first.type).toBe('matchPicture');
    const wrong = first.optionItemIds!.map(text).find((t) => t !== first.accepted[0]!.text)!;
    await fireEvent.press(await screen.findByRole('radio', { name: wrong }));
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Not quite')).toBeTruthy();
    const session = ports.attempts.saves.at(-1)!.record.session as { queue: string[] };
    expect(session.queue.at(-1)).toBe(first.exerciseId);
  });

  it('accepts a typed answer with missing marks, with the teaching note', async () => {
    const e03 = byId.get('l1.e03')!;
    const marked = e03.accepted[0]!.text;
    const bare = marked.normalize('NFD').replace(/\p{M}/gu, '');
    expect(bare).not.toBe(marked);
    const ports = fakePorts({ attempts: savedAt('l1.e03') });
    await show(ports);
    await fireEvent.changeText(await screen.findByLabelText('Your answer'), bare);
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Written with its marks:')).toBeTruthy();
    const last = ports.attempts.saves.at(-1)!.record.answers.at(-1) as { outcome: string };
    expect(last.outcome).toBe('acceptedWithDifferences');
  });

  it('a skip carries no penalty', async () => {
    const ports = fakePorts();
    await show(ports);
    const [picture] = await screen.findAllByTestId(/^picture-/);
    await fireEvent(picture!, 'error', { nativeEvent: { error: 'x' } });
    await waitFor(() =>
      expect(screen.getByRole('progressbar').props.accessibilityValue).toEqual({ text: '0 of 11' }),
    );
    const saved = ports.attempts.saves.at(-1)!.record;
    expect(saved.session).toMatchObject({
      skipped: [{ exerciseId: order[0], reason: 'mediaFailure' }],
      missed: [],
    });
    expect(saved.answers).toEqual([
      expect.objectContaining({ exerciseId: order[0], outcome: 'skipped' }),
    ]);
  });

  it('completion saves the same record as the app, then finishes', async () => {
    const last = order.at(-1)!;
    const ports = fakePorts({ attempts: savedAt(last) });
    const navigation = await show(ports);
    await answerCorrectly(byId.get(last)!);
    await screen.findByTestId('feedback');
    const save = ports.attempts.saves.at(-1)!;
    expect(save.lessonId).toBe('l1');
    expect(save.record.answers).toEqual([
      {
        attemptId: expect.stringMatching(UUIDV7),
        exerciseId: last,
        input: expect.objectContaining({ kind: 'typed' }),
        outcome: 'correct',
        differences: [],
        items: expect.any(Array),
      },
    ]);
    expect(save.record.session).toMatchObject({ lessonId: 'l1', position: order.length });
    expect(save.outcomes).toEqual({
      attemptId: (save.record.answers[0] as { attemptId: string }).attemptId,
      courseId: fx.course.courseId,
      lessonId: 'l1',
      exerciseId: last,
      inputKind: 'typed',
      items: (save.record.answers[0] as { items: unknown }).items,
    });
    await continueOn();
    expect(navigation.onFinish).toHaveBeenCalledWith({
      kind: 'complete',
      lessonId: 'l1',
      answered: order.length,
    });
  });

  it('a report goes to the ReportSink only', async () => {
    const ports = fakePorts({ attempts: savedAt('l1.e03') });
    await show(ports);
    const e03 = byId.get('l1.e03')!;
    await fireEvent.changeText(await screen.findByLabelText('Your answer'), e03.accepted[0]!.text);
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    await fireEvent.press(await screen.findByTestId('feedback-report'));
    const sheet = await screen.findByTestId('report-sheet');
    await fireEvent.press(within(sheet).getByTestId('report-reason-other'));
    const saves = ports.attempts.saves.length;
    await fireEvent.press(within(sheet).getByRole('button', { name: 'Send report' }));
    expect(await screen.findByTestId('report-saved')).toBeTruthy();
    expect(ports.reports.queued).toEqual([
      expect.objectContaining({
        courseId: fx.course.courseId,
        lessonId: 'l1',
        exerciseId: 'l1.e03',
        reason: 'other',
        typedAnswer: e03.accepted[0]!.text.normalize('NFC'),
      }),
    ]);
    expect(ports.attempts.saves).toHaveLength(saves);
    expect(ports.settings.setSetting).not.toHaveBeenCalled();
    expect(ports.network).not.toHaveBeenCalled();
  });

  it('a lesson that is not installed asks for a download, worded by the network port', async () => {
    const ports = fakePorts({ installed: ['l1'], connected: false });
    const navigation = await show(ports, nav(), 'l2');
    expect(await screen.findByText(/You’re offline/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Go to Downloads' }));
    expect(navigation.onToDownloads).toHaveBeenCalled();
  });
});
