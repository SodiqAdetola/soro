// T060: complete a translation by typing the missing word.
import { fireEvent, screen } from '@testing-library/react-native';
import { TypeMissingWord } from '../../../src/exercises/TypeMissingWord.tsx';
import { expectAccessible } from '../../helpers/a11y.ts';
import { exercise, grade, lastAnswer, props } from '../../helpers/exercise-ctx.tsx';
import { renderWithProviders } from '../../helpers/render.tsx';
import { renderRtl } from '../../helpers/render-rtl.tsx';

describe('TypeMissingWord', () => {
  it('shows the sentence with an announced blank and its translation', async () => {
    await renderWithProviders(<TypeMissingWord {...props(exercise('l1.e05'))} />);
    expect(screen.getByLabelText('z\u1ECD\u0301k\u1EB9\u0300 blank')).toBeTruthy();
    expect(screen.getByText('test phrase AB')).toBeTruthy();
  });

  it('submits the typed word and grades it', async () => {
    const e = exercise('l1.e05');
    const p = props(e);
    await renderWithProviders(<TypeMissingWord {...p} />);
    await fireEvent.changeText(screen.getByLabelText('Your answer'), 'v\u00E0\u1E63\u00ED');
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    expect(grade(e, lastAnswer(p)).outcome).toBe('correct');
  });

  it('is accessible and renders in RTL', async () => {
    expectAccessible(await renderRtl(<TypeMissingWord {...props(exercise('l1.e05'))} />));
  });
});
