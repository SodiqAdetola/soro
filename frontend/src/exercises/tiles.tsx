// The tile answer builder shared by WordBankBuild and BuildWhatYouHear (T060, T108, T222; FR-006,
// FR-007; screens.md 2). Tiles are joined the way the answer language's profile segments words
// (engine joinWords), never assuming spaces. Placed tiles sit on the answer line, the most recent
// one selected; used tiles leave a same-size ghost in the bank. A target-language tile with a
// clip plays it on the tap that moves it from the bank to the answer line; returning it to the
// bank is silent, and placed tiles show no speaker icon (T239; FR-080).
import type { Exercise } from '@soro/content-schema';
import { StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import type { GradeContext } from '../lesson/grade.ts';
import { useLessonAudio } from '../lesson/item-audio.tsx';
import { useStyles, type Theme } from '../ui/theme.tsx';
import { WordTile, WordTileGhost } from '../ui/WordTile.tsx';
import { profileOf } from './shared.tsx';

/** The tiles' words, by index in `optionItemIds`. */
export const tileWords = (exercise: Exercise, ctx: GradeContext): string[] =>
  exercise.optionItemIds.map((id) => ctx.items.get(id)?.text ?? '');

export function TileBuilder({
  exercise,
  ctx,
  chosen,
  onChange,
  disabled,
}: {
  exercise: Exercise;
  ctx: GradeContext;
  /** Indexes of the placed tiles, in order. */
  chosen: number[];
  onChange: (chosen: number[]) => void;
  disabled: boolean;
}) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const tiles = tileWords(exercise, ctx);
  const answerIn = profileOf(ctx, exercise.accepted[0]!.itemId);
  const lang = answerIn.screenReaderLang;
  const audio = useLessonAudio();
  const idOf = (i: number) => exercise.optionItemIds[i]!;
  const target = (i: number) => ctx.items.get(idOf(i))?.languageCode === ctx.target.languageCode;
  const audible = (i: number) => target(i) && audio.hasClip(idOf(i));
  const hear = (i: number) => {
    if (target(i)) audio.play(idOf(i));
  };
  return (
    <>
      <View
        testID="wordbank-answer"
        accessible={chosen.length === 0}
        accessibilityLabel={chosen.length === 0 ? t('exercises.answerEmpty') : undefined}
        style={[styles.row, styles.answer, { direction: answerIn.direction }]}
      >
        {chosen.map((i, n) => (
          <WordTile
            key={`${i}`}
            testID={`wordbank-chosen-${n}`}
            word={tiles[i]!}
            label={t('exercises.removeTile', { word: tiles[i]! })}
            languageTag={lang}
            selected={n === chosen.length - 1}
            disabled={disabled}
            onPress={() => onChange(chosen.filter((x) => x !== i))}
          />
        ))}
      </View>
      <View style={[styles.row, styles.bank, { direction: answerIn.direction }]}>
        {tiles.map((word, i) =>
          chosen.includes(i) ? (
            <WordTileGhost key={i} word={word} />
          ) : (
            <WordTile
              key={i}
              testID={`wordbank-tile-${i}`}
              word={word}
              label={t('exercises.addTile', { word })}
              languageTag={lang}
              disabled={disabled}
              audible={audible(i)}
              onPress={() => {
                hear(i);
                onChange([...chosen, i]);
              }}
            />
          ),
        )}
      </View>
    </>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] },
    // bundle.css `.so-answer-line`: a ruled line the placed tiles sit on.
    answer: {
      minHeight: 64,
      alignItems: 'flex-end',
      paddingBottom: t.space[2],
      borderBottomWidth: 2,
      borderBottomColor: t.color.border,
    },
    bank: { justifyContent: 'center' },
  });
