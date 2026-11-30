// T240 (FR-081): tapping a target-language word in a prompt sentence shows its meaning, from its
// learning item, and plays the word's clip. Words are matched with the profile's tokenizer (the
// synthetic language has no spaces and is right to left). A word that is the tested answer gets no
// hint. The hint is dismissed by its close control or a tap elsewhere; screen readers get each
// hinted word as a button, "word, meaning". The sentence text is never altered (FR-011).
import { fireEvent, screen } from '@testing-library/react-native';
import { ItemText } from '../../src/exercises/shared.tsx';
import { hintSegments } from '../../src/lesson/word-hints.tsx';
import type { WordHintInfo } from '../../src/lesson/item-audio.tsx';
import { expectAccessible } from '../helpers/a11y.ts';
import { WithAudio, ctx, text } from '../helpers/exercise-ctx.tsx';
import { players } from '../helpers/expo-audio.ts';
import { readFixture } from '../helpers/packs.ts';
import { profile } from '../helpers/profiles.ts';
import { renderWithProviders } from '../helpers/render.tsx';
import { pseudo, renderRtl } from '../helpers/render-rtl.tsx';

beforeEach(() => {
  players.length = 0;
});
const flush = () => new Promise((r) => setTimeout(r, 0));

const yo = profile('yo');
const zz = profile('zz-synthetic');

/** Forms → hint info, for a fixture course, as the lesson audio builds them. */
function formsOf(courseId: string): Map<string, WordHintInfo> {
  const fx = readFixture(courseId);
  const items = new Map(fx.items.map((i) => [i.itemId, i]));
  return new Map(
    fx.learningItems.flatMap((li) =>
      li.formItemIds.map((f) => [
        items.get(f)!.text!,
        { formItemId: f, meaning: items.get(li.meaningItemId)!.text! },
      ]),
    ),
  );
}

describe('hintSegments', () => {
  it('splits a spaced sentence into hinted words, and rejoins to the exact text (yo)', () => {
    const sentence = text('yo.p1'); // two forms: wA and wB
    const segs = hintSegments(sentence, yo, formsOf('yo-from-en-dev'));
    expect(segs.map((s) => s.text).join('')).toBe(sentence);
    expect(segs.filter((s) => s.hint).map((s) => s.hint!.formItemId)).toEqual(['yo.wA', 'yo.wB']);
    expect(segs.find((s) => s.hint)!.hint!.meaning).toBe('test word A');
  });

  it('matches forms across several tokens with segmentation "none" (zz-synthetic)', () => {
    const fx = readFixture('zz-synthetic-dev');
    const sentence = fx.items.find((i) => i.itemId === 'zz.p1')!.text!;
    const segs = hintSegments(sentence, zz, formsOf('zz-synthetic-dev'));
    expect(segs.map((s) => s.text).join('')).toBe(sentence);
    expect(segs.map((s) => s.hint?.formItemId)).toEqual(['zz.wA', 'zz.wB']);
  });

  it('prefers the longest form, so a phrase wins over its words', () => {
    const forms = formsOf('yo-from-en-dev');
    forms.set(text('yo.p1'), { formItemId: 'yo.p1', meaning: 'test phrase AB' });
    const segs = hintSegments(text('yo.p1'), yo, forms);
    expect(segs).toEqual([
      { text: text('yo.p1'), hint: expect.objectContaining({ formItemId: 'yo.p1' }) },
    ]);
  });

  it('gives no hint for a word whose form or meaning is an accepted answer', () => {
    const forms = formsOf('yo-from-en-dev');
    const byMeaning = hintSegments(text('yo.p1'), yo, forms, new Set(['test word A']));
    expect(byMeaning.filter((s) => s.hint).map((s) => s.hint!.formItemId)).toEqual(['yo.wB']);
    const byForm = hintSegments(text('yo.p1'), yo, forms, new Set([text('yo.wB')]));
    expect(byForm.filter((s) => s.hint).map((s) => s.hint!.formItemId)).toEqual(['yo.wA']);
  });

  it('leaves text with no known form as one plain segment', () => {
    expect(hintSegments('qqq rrr', yo, formsOf('yo-from-en-dev'))).toEqual([{ text: 'qqq rrr' }]);
  });
});

describe('WordHint in a prompt sentence', () => {
  const [wordA, wordB] = text('yo.p1').split(' ') as [string, string];
  const sentence = (opts: { hiddenTexts?: string[]; canPlay?: boolean } = {}) => (
    <WithAudio hints {...opts}>
      <ItemText ctx={ctx} itemId="yo.p1" />
    </WithAudio>
  );

  it.each(['light', 'dark'] as const)(
    'a tapped word shows its meaning and plays its clip; close dismisses it (%s)',
    async (scheme) => {
      await renderWithProviders(sentence(), { scheme });
      const word = screen.getByRole('button', { name: `${wordA}, test word A` });
      await fireEvent.press(word);
      await flush();
      expect(screen.getByTestId('hint-yo.p1')).toBeTruthy();
      expect(screen.getByText('test word A')).toBeTruthy();
      expect(players.at(-1)!.uri).toMatch(/media\/clipA\.m4a$/);
      expect(players.at(-1)!.play).toHaveBeenCalled();
      expectAccessible(screen as never);
      await fireEvent.press(screen.getByRole('button', { name: 'Close hint' }));
      expect(screen.queryByTestId('hint-yo.p1')).toBeNull();
    },
  );

  it('tapping another word moves the hint; tapping elsewhere dismisses it', async () => {
    await renderWithProviders(sentence());
    await fireEvent.press(screen.getByRole('button', { name: `${wordA}, test word A` }));
    await fireEvent.press(screen.getByRole('button', { name: `${wordB}, test word B` }));
    expect(screen.getByText('test word B')).toBeTruthy();
    expect(screen.queryByText('test word A')).toBeNull();
    // A touch anywhere in the exercise closes it.
    const scope = screen.getByTestId('hint-yo.p1').parent!;
    let node = scope;
    while (node.parent && !node.props.onTouchStart) node = node.parent;
    await fireEvent(node, 'touchStart');
    expect(screen.queryByTestId('hint-yo.p1')).toBeNull();
  });

  it('the sentence keeps its play control, and its text is unchanged', async () => {
    await renderWithProviders(sentence());
    expect(screen.getByTestId('play-yo.p1')).toBeTruthy();
    expect(screen.getByText(wordA)).toBeTruthy();
    expect(screen.getByText(wordB)).toBeTruthy();
  });

  it('a word that is the tested answer is not a hint button', async () => {
    await renderWithProviders(sentence({ hiddenTexts: ['test word A'] }));
    expect(screen.queryByRole('button', { name: `${wordA}, test word A` })).toBeNull();
    expect(screen.getByRole('button', { name: `${wordB}, test word B` })).toBeTruthy();
  });

  it('"I can\'t use audio": the hint shows, nothing plays', async () => {
    await renderWithProviders(sentence({ canPlay: false }));
    await fireEvent.press(screen.getByRole('button', { name: `${wordA}, test word A` }));
    await flush();
    expect(screen.getByText('test word A')).toBeTruthy();
    expect(players).toHaveLength(0);
  });

  it('outside a lesson (no hint scope) the sentence is plain text', async () => {
    await renderWithProviders(<ItemText ctx={ctx} itemId="yo.p1" />);
    expect(screen.queryByRole('button', { name: /test word A/ })).toBeNull();
    expect(screen.getByText(text('yo.p1'))).toBeTruthy();
  });

  it('renders in the RTL pseudo-locale', async () => {
    await renderRtl(sentence());
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(`^${wordA}`) }));
    expect(screen.getByRole('button', { name: pseudo('Close hint') })).toBeTruthy();
  });
});
