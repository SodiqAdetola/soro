// T060: choose the correct translation, both directions.
import { fireEvent, screen } from '@testing-library/react-native';
import { ChooseTranslation } from '../../../src/exercises/ChooseTranslation.tsx';
import { expectAccessible } from '../../helpers/a11y.ts';
import { exercise, grade, lastAnswer, props, text } from '../../helpers/exercise-ctx.tsx';
import { renderWithProviders } from '../../helpers/render.tsx';
import { renderRtl } from '../../helpers/render-rtl.tsx';

describe('ChooseTranslation', () => {
  it.each(['l1.e08', 'l1.e09'])('%s: the right option is correct', async (id) => {
    const e = exercise(id);
    const p = props(e);
    await renderWithProviders(<ChooseTranslation {...p} />);
    const right = e.optionItemIds.find((o) => text(o) === e.accepted[0]!.text)!;
    await fireEvent.press(screen.getByTestId(`option-${right}`));
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    expect(grade(e, lastAnswer(p)).outcome).toBe('correct');
  });

  it('announces each option in its own language', async () => {
    const e = exercise('l1.e09'); // base prompt, target options
    await renderWithProviders(<ChooseTranslation {...props(e)} />);
    for (const r of screen.getAllByRole('radio')) expect(r.props.accessibilityLanguage).toBe('yo');
  });

  it('is accessible and renders in RTL', async () => {
    expectAccessible(await renderRtl(<ChooseTranslation {...props(exercise('l1.e08'))} />));
  });
});
