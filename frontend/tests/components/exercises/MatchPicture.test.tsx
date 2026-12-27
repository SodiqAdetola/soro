// T060: match a word to a picture. Pictures are radios labelled with their captions; a picture
// that fails to load reports a media failure (the runner skips the exercise).
import { fireEvent, screen } from '@testing-library/react-native';
import { MatchPicture } from '../../../src/exercises/MatchPicture.tsx';
import { expectAccessible } from '../../helpers/a11y.ts';
import { exercise, grade, lastAnswer, props } from '../../helpers/exercise-ctx.tsx';
import { renderWithProviders } from '../../helpers/render.tsx';
import { renderRtl } from '../../helpers/render-rtl.tsx';

describe('MatchPicture', () => {
  it('labels each picture with its caption and grades the choice', async () => {
    const e = exercise('l1.e10');
    const p = props(e);
    await renderWithProviders(<MatchPicture {...p} />);
    await fireEvent.press(screen.getByRole('radio', { name: 'test picture A' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Check' }));
    expect(grade(e, lastAnswer(p)).outcome).toBe('correct');
    expect(grade(e, { kind: 'selected', optionItemId: 'yo.picB' }).outcome).toBe('incorrect');
  });

  it('loads pictures from the installed pack', async () => {
    await renderWithProviders(<MatchPicture {...props(exercise('l1.e10'))} />);
    expect([screen.getByTestId('picture-yo.picA').props.source].flat()).toEqual([
      expect.objectContaining({ uri: 'file:///pack/media/picA.webp' }),
    ]);
  });

  it('reports a picture that fails to load', async () => {
    const p = props(exercise('l1.e10'));
    await renderWithProviders(<MatchPicture {...p} />);
    await fireEvent(screen.getByTestId('picture-yo.picA'), 'error', {
      nativeEvent: { error: 'x' },
    });
    expect(p.onMediaFailure).toHaveBeenCalled();
  });

  it('is accessible and renders in RTL', async () => {
    expectAccessible(await renderRtl(<MatchPicture {...props(exercise('l1.e10'))} />));
  });
});
