// T239 (FR-080, FR-083): target-language word-bank tiles play their clip on the tap that moves
// them from the bank to the answer line (never on the tap that returns them), and answer options
// on the tap that selects them; both show a small speaker icon. Nothing plays,
// and there is no icon, with "I can't use audio" on. Screen readers hear the same label and
// action as before; the icon is hidden from them.
import { fireEvent, screen } from '@testing-library/react-native';
import { BuildWhatYouHear } from '../../src/exercises/BuildWhatYouHear.tsx';
import { ChooseTranslation } from '../../src/exercises/ChooseTranslation.tsx';
import { WordBankBuild } from '../../src/exercises/WordBankBuild.tsx';
import { expectAccessible } from '../helpers/a11y.ts';
import { WithAudio, exercise, lastAnswer, props, text, ctx } from '../helpers/exercise-ctx.tsx';
import { players } from '../helpers/expo-audio.ts';
import { renderWithProviders } from '../helpers/render.tsx';
import { pseudo, renderRtl } from '../helpers/render-rtl.tsx';

beforeEach(() => {
  players.length = 0;
});

const clipFile = (itemId: string) => {
  const clip = ctx.items.get(ctx.items.get(itemId)!.audioItemId!)!;
  return `file:///pack/${clip.mediaPath}`;
};
const playedUris = () => players.filter((p) => p.play.mock.calls.length).map((p) => p.uri);
// The speaker icon is hidden from screen readers, so queries must include hidden elements.
const HIDDEN = { includeHiddenElements: true };
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('word-bank tiles (l1.e01: target-language tiles)', () => {
  const e = exercise('l1.e01');
  const words = e.accepted[0]!.text.split(' ');
  const idOf = (w: string) => e.optionItemIds.find((id) => text(id) === w)!;
  const index = (w: string) => e.optionItemIds.indexOf(idOf(w));

  it.each(['light', 'dark'] as const)(
    'adding a tile plays it once and places it; returning it plays nothing (%s)',
    async (scheme) => {
      const p = props(e);
      await renderWithProviders(
        <WithAudio>
          <WordBankBuild {...p} />
        </WithAudio>,
        { scheme },
      );
      expect(screen.getByTestId(`wordbank-tile-${index(words[0]!)}-audio`, HIDDEN)).toBeTruthy();
      // Hidden from screen readers: they hear "Add …" as before.
      expect(screen.queryByTestId(`wordbank-tile-${index(words[0]!)}-audio`)).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: `Add ${words[0]}` }));
      await flush();
      expect(playedUris()).toEqual([clipFile(idOf(words[0]!))]);
      expect(players.filter((x) => x.play.mock.calls.length)[0]!.play).toHaveBeenCalledTimes(1);
      // Placed, exactly as before; on the answer line it no longer shows the speaker icon.
      expect(screen.getByRole('button', { name: `Remove ${words[0]}` })).toBeTruthy();
      expect(screen.queryByTestId('wordbank-chosen-0-audio', HIDDEN)).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: `Remove ${words[0]}` }));
      await flush();
      expect(playedUris()).toEqual([clipFile(idOf(words[0]!))]);
      expect(players.reduce((n, x) => n + x.play.mock.calls.length, 0)).toBe(1);
      expect(screen.getByRole('button', { name: `Add ${words[0]}` })).toBeTruthy();
      expectAccessible(screen as never);
    },
  );

  it('one clip at a time: a new tap stops the previous clip', async () => {
    await renderWithProviders(
      <WithAudio>
        <WordBankBuild {...props(e)} />
      </WithAudio>,
    );
    await fireEvent.press(screen.getByRole('button', { name: `Add ${words[0]}` }));
    await fireEvent.press(screen.getByRole('button', { name: `Add ${words[1]}` }));
    await flush();
    expect(players[0]!.remove).toHaveBeenCalled();
  });

  it('the answer is unchanged by hearing tiles', async () => {
    const p = props(e);
    await renderWithProviders(
      <WithAudio>
        <WordBankBuild {...p} />
      </WithAudio>,
    );
    for (const w of words) await fireEvent.press(screen.getByRole('button', { name: `Add ${w}` }));
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    expect(lastAnswer(p)).toEqual({ kind: 'tiles', value: words });
  });

  it('"I can\'t use audio": no icon, nothing plays, tiles work as before', async () => {
    await renderWithProviders(
      <WithAudio canPlay={false}>
        <WordBankBuild {...props(e)} />
      </WithAudio>,
    );
    expect(screen.queryByTestId(`wordbank-tile-${index(words[0]!)}-audio`, HIDDEN)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: `Add ${words[0]}` }));
    await flush();
    expect(players).toHaveLength(0);
    expect(screen.getByRole('button', { name: `Remove ${words[0]}` })).toBeTruthy();
  });

  it('renders in the RTL pseudo-locale', async () => {
    await renderRtl(
      <WithAudio>
        <WordBankBuild {...props(e)} />
      </WithAudio>,
    );
    expect(screen.getByText(pseudo('Build the sentence from the words below'))).toBeTruthy();
    expect(screen.getByTestId(`wordbank-tile-${index(words[0]!)}-audio`, HIDDEN)).toBeTruthy();
  });
});

describe('build what you hear (l3.e05: target-language tiles)', () => {
  const e = exercise('l3.e05');
  const words = e.accepted[0]!.text.split(' ');
  const idOf = (w: string) => e.optionItemIds.find((id) => text(id) === w)!;

  it('adding a tile plays it once; returning it plays nothing', async () => {
    await renderWithProviders(
      <WithAudio>
        <BuildWhatYouHear {...props(e, { onCantListen: jest.fn() })} />
      </WithAudio>,
    );
    await fireEvent.press(screen.getByRole('button', { name: `Add ${words[0]}` }));
    await flush();
    expect(playedUris()).toEqual([clipFile(idOf(words[0]!))]);
    await fireEvent.press(screen.getByRole('button', { name: `Remove ${words[0]}` }));
    await flush();
    expect(players.reduce((n, x) => n + x.play.mock.calls.length, 0)).toBe(1);
    expect(screen.getByRole('button', { name: `Add ${words[0]}` })).toBeTruthy();
  });
});

describe('answer options (l1.e09: target-language options)', () => {
  const e = exercise('l1.e09');
  const target = e.optionItemIds[0]!;

  it.each(['light', 'dark'] as const)(
    'a tap plays the option and selects it (%s)',
    async (scheme) => {
      const p = props(e);
      await renderWithProviders(
        <WithAudio>
          <ChooseTranslation {...p} />
        </WithAudio>,
        { scheme },
      );
      expect(screen.getByTestId(`option-${target}-audio`, HIDDEN)).toBeTruthy();
      await fireEvent.press(screen.getByTestId(`option-${target}`));
      await flush();
      expect(playedUris()).toEqual([clipFile(target)]);
      expect(screen.getByTestId(`option-${target}`).props.accessibilityState).toMatchObject({
        checked: true,
      });
      // The label is the option's text, as before; the icon is not announced.
      expect(screen.getByRole('radio', { name: text(target) })).toBeTruthy();
      expectAccessible(screen as never);
    },
  );

  it('base-language options neither play nor show the icon (l1.e08)', async () => {
    const base = exercise('l1.e08');
    await renderWithProviders(
      <WithAudio>
        <ChooseTranslation {...props(base)} />
      </WithAudio>,
    );
    const opt = base.optionItemIds[0]!;
    expect(screen.queryByTestId(`option-${opt}-audio`, HIDDEN)).toBeNull();
    await fireEvent.press(screen.getByTestId(`option-${opt}`));
    await flush();
    expect(playedUris()).toEqual([]);
  });

  it('"I can\'t use audio": nothing plays', async () => {
    await renderWithProviders(
      <WithAudio canPlay={false}>
        <ChooseTranslation {...props(e)} />
      </WithAudio>,
    );
    await fireEvent.press(screen.getByTestId(`option-${target}`));
    await flush();
    expect(players).toHaveLength(0);
  });
});
