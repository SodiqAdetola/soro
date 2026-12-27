// T060: match pairs across the base and target languages.
import { fireEvent, screen } from '@testing-library/react-native';
import { MatchPairs } from '../../../src/exercises/MatchPairs.tsx';
import { expectAccessible } from '../../helpers/a11y.ts';
import { exercise, grade, lastAnswer, props, text } from '../../helpers/exercise-ctx.tsx';
import { renderWithProviders } from '../../helpers/render.tsx';
import { renderRtl } from '../../helpers/render-rtl.tsx';

const e = exercise('l1.e12');
const optionFor = (i: number) => e.optionItemIds.find((o) => text(o) === e.accepted[i]!.text)!;

describe('MatchPairs', () => {
  it('pairs each prompt with an option, then submits all pairs', async () => {
    const p = props(e);
    await renderWithProviders(<MatchPairs {...p} />);
    expect(screen.getByRole('button', { name: 'Check' }).props.accessibilityState.disabled).toBe(
      true,
    );
    // The first prompt is active; choosing an option pairs it and moves on to the next prompt.
    for (let i = 0; i < e.promptItemIds.length; i++) {
      await fireEvent.press(screen.getByTestId(`pair-option-${optionFor(i)}`));
    }
    expect(
      screen.getByLabelText(`${text(e.promptItemIds[0]!)}, matched with ${e.accepted[0]!.text}`),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    expect(lastAnswer(p)).toMatchObject({ kind: 'pairs' });
    expect(grade(e, lastAnswer(p)).outcome).toBe('correct');
  });

  it('a swapped pair is incorrect, and the feedback lists every correct pair', async () => {
    const r = grade(e, {
      kind: 'pairs',
      pairs: [
        { promptItemId: e.promptItemIds[0]!, optionItemId: optionFor(1) },
        { promptItemId: e.promptItemIds[1]!, optionItemId: optionFor(0) },
        { promptItemId: e.promptItemIds[2]!, optionItemId: optionFor(2) },
      ],
    });
    expect(r.outcome).toBe('incorrect');
    expect(r.pairs).toHaveLength(3);
  });

  it('a prompt can be re-matched; an option is used only once', async () => {
    await renderWithProviders(<MatchPairs {...props(e)} />);
    await fireEvent.press(screen.getByTestId(`pair-option-${optionFor(1)}`)); // prompt 0 <- option 1
    await fireEvent.press(screen.getByTestId(`pair-option-${optionFor(1)}`)); // prompt 1 <- option 1
    expect(screen.getByLabelText(`${text(e.promptItemIds[0]!)}, Not matched yet`)).toBeTruthy();
  });

  it('is accessible and renders in RTL', async () => {
    expectAccessible(await renderRtl(<MatchPairs {...props(e)} />));
  });
});
