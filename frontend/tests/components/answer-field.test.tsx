// T292 (FR-098): every typed answer field accepts at most 200 characters, counted as Unicode code
// points after NFC (the same count as the report and the database), and simply stops accepting more,
// typed or pasted. No message, and nothing is cut later.
import { fireEvent, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { TypeMissingWord } from '../../src/exercises/TypeMissingWord.tsx';
import { TypeTranslation } from '../../src/exercises/TypeTranslation.tsx';
import { TypeWhatYouHear } from '../../src/exercises/TypeWhatYouHear.tsx';
import { AnswerField } from '../../src/ui/AnswerField.tsx';
import { exercise, lastAnswer, props } from '../helpers/exercise-ctx.tsx';
import { readFixture } from '../helpers/packs.ts';
import { renderWithProviders } from '../helpers/render.tsx';

function Field({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <AnswerField
      value={value}
      onChange={setValue}
      onSubmit={() => {}}
      disabled={false}
      languageTag="yo"
      direction="ltr"
      accessibilityLabel="Your answer"
    />
  );
}

const firstOf = (type: string) =>
  readFixture('yo-from-en-dev').exercises.find((x) => x.type === type)!.exerciseId;
const input = () => screen.getByLabelText('Your answer');
const a = (n: number) => 'a'.repeat(n);
// ẹ́ typed decomposed: e, combining dot below, combining acute. After NFC: ẹ (U+1EB9) + acute.
const STACKED = 'ẹ́';

describe('AnswerField: at most 200 characters', () => {
  it('takes typing up to 200 and refuses the 201st', async () => {
    await renderWithProviders(<Field initial={a(199)} />);
    await fireEvent.changeText(input(), a(200));
    expect(input().props.value).toBe(a(200));
    await fireEvent.changeText(input(), a(201));
    expect(input().props.value).toBe(a(200));
    // Deleting still works.
    await fireEvent.changeText(input(), a(150));
    expect(input().props.value).toBe(a(150));
  });

  it('refuses a paste that would pass 200, keeping what was there', async () => {
    await renderWithProviders(<Field initial="ab" />);
    await fireEvent.changeText(input(), 'ab' + a(300));
    expect(input().props.value).toBe('ab');
    await fireEvent.changeText(input(), 'ab' + a(198));
    expect(input().props.value).toBe('ab' + a(198));
  });

  it('counts a stacked-mark letter as its code points after NFC, and refuses it whole', async () => {
    await renderWithProviders(<Field initial={a(198)} />);
    // 198 + 2 code points after NFC = 200: taken, although it is 201 UTF-16 units as typed.
    await fireEvent.changeText(input(), a(198) + STACKED);
    expect(input().props.value).toBe(a(198) + STACKED);
    await fireEvent.changeText(input(), a(199));
    // 199 + 2 = 201: refused whole, never cut to a bare ẹ or e.
    await fireEvent.changeText(input(), a(199) + STACKED);
    expect(input().props.value).toBe(a(199));
  });

  it('shows no message when it stops', async () => {
    await renderWithProviders(<Field initial={a(200)} />);
    await fireEvent.changeText(input(), a(201));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('every typed exercise uses the capped field', () => {
  it.each([
    ['typeTranslation', TypeTranslation],
    ['typeMissingWord', TypeMissingWord],
    ['typeWhatYouHear', TypeWhatYouHear],
  ] as const)('%s', async (type, Component) => {
    const e = exercise(firstOf(type));
    const p = props(e, { onCantListen: jest.fn() });
    await renderWithProviders(<Component {...p} />);
    await fireEvent.changeText(input(), a(200));
    await fireEvent.changeText(input(), a(201));
    expect(input().props.value).toBe(a(200));
    await fireEvent(input(), 'submitEditing');
    expect(lastAnswer(p)).toEqual({ kind: 'typed', value: a(200) });
  });
});
