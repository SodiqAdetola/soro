// T206: the Tip sheet (FR-072): shown once at unit start, one tap from the lesson header, hides a
// withdrawn Tip, labelled for screen readers, and rendered in RTL.
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { LessonRunner } from '../../app/lesson/[lessonId].tsx';
import { TipSheet, visibleTips } from '../../src/lesson/Tips.tsx';
import { seenTipIds } from '../../src/sync/item-outcomes.ts';
import { expectAccessible } from '../helpers/a11y.ts';
import { renderWithProviders } from '../helpers/render.tsx';
import { pseudo, renderRtl } from '../helpers/render-rtl.tsx';
import { fixture, installedContent, renderScreen } from '../helpers/screen.tsx';

const mockRouter = { push: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => ({}) }));

const items = new Map(fixture.items.map((i) => [i.itemId, i]));
const yo = { screenReaderLang: 'yo', direction: 'ltr' as const };
const en = { screenReaderLang: 'en', direction: 'ltr' as const };

describe('TipSheet', () => {
  it('shows titles, explanations and target-language examples, labelled by language', async () => {
    await renderWithProviders(
      <TipSheet
        visible
        tips={fixture.tips}
        items={items}
        target={yo}
        base={en}
        onClose={() => {}}
      />,
    );
    expect(screen.getByRole('header', { name: 'Tips' })).toBeTruthy();
    const title = screen.getByText('test tip: getting started');
    expect(title.props.accessibilityLanguage).toBe('en');
    expect(screen.getByText('test explanation: this unit uses made-up test words.')).toBeTruthy();
    const example = screen.getByText(items.get('yo.wA')!.text!);
    expect(example.props.accessibilityLanguage).toBe('yo');
    expectAccessible(screen);
  });

  it('is dismissible in one tap, from the close button or "Got it"', async () => {
    const onClose = jest.fn();
    await renderWithProviders(
      <TipSheet
        visible
        tips={fixture.tips}
        items={items}
        target={yo}
        base={en}
        onClose={onClose}
      />,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Close tips' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Got it' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('shows a play button only when an audio service is supplied', async () => {
    const tips = [
      {
        ...fixture.tips[0]!,
        blocks: [{ kind: 'example' as const, itemId: 'yo.wA', audioItemId: 'yo.wA' }],
      },
    ];
    const { rerender } = await renderWithProviders(
      <TipSheet visible tips={tips} items={items} target={yo} base={en} onClose={() => {}} />,
    );
    expect(screen.queryByRole('button', { name: 'Play the example' })).toBeNull();
    const onPlay = jest.fn();
    await rerender(
      <TipSheet
        visible
        tips={tips}
        items={items}
        target={yo}
        base={en}
        onClose={() => {}}
        onPlay={onPlay}
      />,
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Play the example' }));
    expect(onPlay).toHaveBeenCalledWith('yo.wA');
  });

  it('visibleTips hides a Tip whose title or any block item is withdrawn (FR-013)', () => {
    expect(visibleTips(fixture.tips, items, new Set()).map((t) => t.tipId)).toEqual([
      'tip.u1.start',
      'tip.u1.marks',
    ]);
    expect(
      visibleTips(fixture.tips, items, new Set(['en.tip.marks.body'])).map((t) => t.tipId),
    ).toEqual(['tip.u1.start']);
    expect(visibleTips(fixture.tips, items, new Set(['yo.wA'])).map((t) => t.tipId)).toEqual([
      'tip.u1.marks',
    ]);
  });

  it('renders in RTL', async () => {
    expectAccessible(
      await renderRtl(
        <TipSheet
          visible
          tips={fixture.tips}
          items={items}
          target={yo}
          base={en}
          onClose={() => {}}
        />,
      ),
    );
    expect(screen.getByRole('button', { name: pseudo('Got it') })).toBeTruthy();
  });
});

describe('Tips in the lesson runner', () => {
  it('shows the unit-start Tip before the first exercise, once', async () => {
    const c = await installedContent();
    const first = await renderScreen(<LessonRunner lessonId="l1" />, c);
    const sheet = await screen.findByTestId('tip-sheet');
    // Only the unit-start Tip, not the on-demand one.
    expect(within(sheet).getByText('test tip: getting started')).toBeTruthy();
    expect(within(sheet).queryByText('test tip: marks')).toBeNull();
    await fireEvent.press(within(sheet).getByRole('button', { name: 'Got it' }));
    await waitFor(async () => expect([...(await seenTipIds(c.db))]).toEqual(['tip.u1.start']));
    expect(screen.queryByTestId('tip-sheet')).toBeNull();
    await first.unmount();

    // Starting lesson 2 of the same unit: not shown again.
    await renderScreen(<LessonRunner lessonId="l2" />, c);
    await screen.findByRole('button', { name: 'Check' });
    expect(screen.queryByTestId('tip-sheet')).toBeNull();
  });

  it('opens every Tip of the unit from the header, one tap away', async () => {
    const c = await installedContent();
    await c.db.runAsync("INSERT INTO tips_seen (tip_id, at) VALUES ('tip.u1.start', 'x')");
    await renderScreen(<LessonRunner lessonId="l1" />, c);
    await screen.findByRole('button', { name: 'Check' });
    expect(screen.queryByTestId('tip-sheet')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Tips' }));
    const sheet = await screen.findByTestId('tip-sheet');
    expect(within(sheet).getByText('test tip: getting started')).toBeTruthy();
    expect(within(sheet).getByText('test tip: marks')).toBeTruthy();
    await fireEvent.press(within(sheet).getByRole('button', { name: 'Close tips' }));
    // The exercise is still there, unchanged.
    expect(screen.getByRole('header', { name: 'Choose the matching picture' })).toBeTruthy();
  });

  it('hides a withdrawn Tip, and the Tips button when none is left', async () => {
    const c = await installedContent();
    for (const id of ['en.tip.start.title', 'en.tip.marks.body']) {
      await c.db.runAsync('INSERT INTO withdrawn_items (item_id, revision) VALUES (?, 1)', id);
    }
    await renderScreen(<LessonRunner lessonId="l1" />, c);
    await screen.findByRole('button', { name: 'Check' });
    expect(screen.queryByTestId('tip-sheet')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tips' })).toBeNull();
  });
});
