// T285: the milestone card (FR-101, FR-103). Shown once on the completion screen after a
// section's section review node (never after a unit's review node), listing the can-do goals
// reached in the section and the current score; dismissible, offline and neutrally worded.
import { fireEvent, screen, within } from '@testing-library/react-native';
import { LessonComplete } from '../../app/lesson/complete.tsx';
import { recordCompletion } from '../../src/sync/local-progress.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { fixtureOutline } from '../helpers/packs.ts';
import { fixture, installedContent, renderScreen } from '../helpers/screen.tsx';

const mockRouter = { push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => ({}) }));
const outline = fixtureOutline(fixture);
const canDo = (unit: string) => fixture.items.find((i) => i.itemId === `en.cando.${unit}`)!.text!;

async function sectionDone() {
  const c = await installedContent(['l1', 'sr1']);
  for (const l of ['l1', 'l2', 'l3', 'r1', 'l4', 'r2']) await recordCompletion(c.db, outline, l);
  return c;
}

describe('the milestone card (T285)', () => {
  it.each(['light', 'dark'] as const)(
    "lists the section's can-do goals and the score after its section review node (%s)",
    async (scheme) => {
      const c = await sectionDone();
      const s = await renderScreen(<LessonComplete lessonId="sr1" />, { ...c, scheme });
      const card = await screen.findByTestId('milestone');
      expect(within(card).getByText('Section complete')).toBeTruthy();
      expect(within(card).getByText(canDo('u1'))).toBeTruthy();
      expect(within(card).getByText(canDo('u2'))).toBeTruthy();
      expect(within(card).getByTestId('milestone-score').props.accessibilityLabel).toBe(
        'Soro Score 20, level A1',
      );
      expect(within(card).queryByText(/!/)).toBeNull();
      expectAccessible(s);
      await fireEvent.press(within(card).getByRole('button', { name: 'Continue' }));
      expect(screen.queryByTestId('milestone')).toBeNull();
    },
  );

  it('is shown once: not again on a replay', async () => {
    const c = await sectionDone();
    await renderScreen(<LessonComplete lessonId="sr1" />, c);
    await screen.findByTestId('milestone');
    await screen.unmount();
    await renderScreen(<LessonComplete lessonId="sr1" />, c);
    await screen.findByText('Review complete');
    expect(screen.queryByTestId('milestone')).toBeNull();
  });

  it("is never shown after a unit's review node", async () => {
    const c = await installedContent(['l1', 'r1']);
    await renderScreen(<LessonComplete lessonId="r1" />, c);
    await screen.findByText('Review complete');
    expect(screen.queryByTestId('milestone')).toBeNull();
  });
});
