// T275: the guidebook (FR-094; docs/design/README.md "GuidebookSheet"). It extends the Tip sheet:
// the unit's key phrases (form, meaning and a play button) and then its Tips, from any installed
// lesson of the unit, offline. Withdrawn key phrases and Tips are hidden.
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { CourseScreen } from '../../app/(tabs)/course.tsx';
import { expectAccessible } from '../helpers/a11y.ts';
import { players } from '../helpers/expo-audio.ts';
import { pseudo } from '../helpers/render-rtl.tsx';
import { installedContent, renderScreen } from '../helpers/screen.tsx';

jest.mock('expo-router', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react') as typeof import('react');
  return {
    useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
    useFocusEffect: (cb: () => void | (() => void)) => React.useEffect(cb, [cb]),
  };
});

async function openGuidebook(c: Awaited<ReturnType<typeof installedContent>>, theme?: 'dark') {
  const s = await renderScreen(<CourseScreen />, { ...c, ...(theme ? { scheme: theme } : {}) });
  await fireEvent.press(await screen.findByTestId('guidebook-u1'));
  return { s, sheet: await screen.findByTestId('tip-sheet') };
}

describe('Guidebook (T275)', () => {
  it.each([undefined, 'dark'] as const)(
    'shows the key phrases with meaning and play button, then the Tips (theme %s)',
    async (theme) => {
      const { s, sheet } = await openGuidebook(await installedContent(), theme);
      expect(within(sheet).getByRole('header', { name: 'Guidebook' })).toBeTruthy();
      expect(within(sheet).getByText('Key phrases')).toBeTruthy();
      const a = within(sheet).getByTestId('phrase-li.wA');
      expect(within(a).getByText('zọ́kẹ̀')).toBeTruthy();
      expect(within(a).getByText('test word A')).toBeTruthy();
      expect(within(within(sheet).getByTestId('phrase-li.wB')).getByText('vàṣí')).toBeTruthy();
      // Then the unit's Tips, as in the Tip sheet.
      expect(within(sheet).getByText('test tip: getting started')).toBeTruthy();
      expectAccessible(s);
    },
  );

  it('plays a key phrase from the installed pack', async () => {
    players.length = 0;
    const { sheet } = await openGuidebook(await installedContent());
    await fireEvent.press(within(sheet).getByRole('button', { name: 'Play zọ́kẹ̀' }));
    await waitFor(() => expect(players.at(-1)?.play).toHaveBeenCalled());
    expect(players.at(-1)!.uri).toMatch(/\/media\/clipA\.m4a$/);
  });

  it('hides a withdrawn key phrase', async () => {
    const c = await installedContent();
    await c.db.runAsync("INSERT INTO withdrawn_items (item_id, revision) VALUES ('en.wA', 1)");
    const { sheet } = await openGuidebook(c);
    expect(within(sheet).queryByTestId('phrase-li.wA')).toBeNull();
    expect(within(sheet).getByTestId('phrase-li.wB')).toBeTruthy();
  });

  it('works in RTL', async () => {
    await renderScreen(<CourseScreen />, { ...(await installedContent()), locale: 'qps-rtl' });
    await fireEvent.press(await screen.findByRole('button', { name: pseudo('Guidebook') }));
    expect(await screen.findByText(pseudo('Key phrases'))).toBeTruthy();
  });
});
