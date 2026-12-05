// T060: build a sentence from a word bank. Tiles are joined the way the profile segments words.
import { fireEvent, screen } from '@testing-library/react-native';
import { WordBankBuild } from '../../../src/exercises/WordBankBuild.tsx';
import { expectAccessible } from '../../helpers/a11y.ts';
import { exercise, grade, lastAnswer, props, text } from '../../helpers/exercise-ctx.tsx';
import { renderWithProviders } from '../../helpers/render.tsx';
import { pseudo, renderRtl } from '../../helpers/render-rtl.tsx';

const e = exercise('l1.e01'); // answer: z\u1ECD\u0301k\u1EB9\u0300 v\u00E0\u1E63\u00ED
const words = e.accepted[0]!.text.split(' ');
const tileIndex = (w: string) => e.optionItemIds.findIndex((id) => text(id) === w);

describe('WordBankBuild', () => {
  it('builds the answer from tiles and grades it (tiles are strict by default)', async () => {
    const p = props(e);
    await renderWithProviders(<WordBankBuild {...p} />);
    expect(screen.getByLabelText('Your answer is empty')).toBeTruthy();
    for (const w of words) await fireEvent.press(screen.getByRole('button', { name: `Add ${w}` }));
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    expect(lastAnswer(p)).toEqual({ kind: 'tiles', value: words });
    expect(grade(e, lastAnswer(p)).outcome).toBe('correct');
  });

  it('removes a chosen tile back to the bank', async () => {
    const p = props(e);
    await renderWithProviders(<WordBankBuild {...p} />);
    await fireEvent.press(screen.getByTestId(`wordbank-tile-${tileIndex(words[1]!)}`));
    await fireEvent.press(screen.getByRole('button', { name: `Remove ${words[1]}` }));
    expect(screen.getByRole('button', { name: `Add ${words[1]}` })).toBeTruthy();
  });

  it('a tile with the wrong tone is incorrect, with a tone difference only (quickstart 3)', () => {
    const r = grade(e, { kind: 'tiles', value: ['z\u1ECD\u0300k\u1EB9\u0300', words[1]!] });
    expect(r.outcome).toBe('incorrect');
    expect(r.differences.map((d) => [d.dimensionId, d.kind])).toEqual([['tone', 'wrong']]);
  });

  it('the wrong order is incorrect', async () => {
    expect(grade(e, { kind: 'tiles', value: [...words].reverse() }).outcome).toBe('incorrect');
  });

  it('is accessible and renders in RTL', async () => {
    const s = await renderRtl(<WordBankBuild {...props(e)} />);
    expect(
      screen.getByRole('header', { name: pseudo('Build the sentence from the words below') }),
    ).toBeTruthy();
    expectAccessible(s);
  });
});
