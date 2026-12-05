// Word hints in target-language sentences (T240; FR-081; docs/design/README.md "WordHint").
//
// A prompt sentence is split with the profile's tokenizer (engine `tokenize`, never spaces), and
// each run of tokens that spells a learning-item form of the lesson becomes a tappable word:
// tapping it shows the form's meaning and plays the form's clip. Forms are matched longest first,
// so a phrase form wins over its words, and a language with `segmentation: none` matches a form
// spanning several characters. The displayed text is the sentence exactly as authored: the
// segments are slices of it, joined they are the whole text (FR-011).
//
// A word whose form or meaning is an accepted answer of the exercise gets no hint: it would give
// the answer away. Hints exist only inside a WordHintScope, which the lesson runner puts around
// each exercise; elsewhere the text is plain.
import type { LanguageProfile } from '@soro/content-schema';
import { tokenize } from '@soro/engine';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { TargetText, type TargetStyle } from '../ui/TargetText.tsx';
import { Text } from '../ui/Text.tsx';
import { useStyles, type Theme } from '../ui/theme.tsx';
import { WordHint } from '../ui/WordHint.tsx';
import { useLessonAudio, type WordHintInfo } from './item-audio.tsx';

const nfc = (s: string) => s.normalize('NFC');

export type Segment = { text: string; hint?: WordHintInfo & { word: string } };

/** Splits `text` into plain and hinted segments. `forms` is keyed by NFC form text; `hidden` holds
 * NFC texts that must not be hinted (the exercise's accepted answers). */
export function hintSegments(
  text: string,
  profile: LanguageProfile,
  forms: ReadonlyMap<string, WordHintInfo>,
  hidden: ReadonlySet<string> = new Set(),
): Segment[] {
  const source = nfc(text);
  const tokens = tokenize(source, profile);
  if (tokens.length === 0 || forms.size === 0) return [{ text: source }];
  // Each form as a token sequence, longest first.
  const candidates = [...forms]
    .filter(([form, info]) => !hidden.has(form) && !hidden.has(nfc(info.meaning)))
    .map(([form, info]) => ({ parts: tokenize(form, profile).map((t) => t.text), info }))
    .filter((c) => c.parts.length > 0)
    .sort((a, b) => b.parts.length - a.parts.length);
  const out: Segment[] = [];
  const push = (seg: Segment) => {
    const last = out.at(-1);
    if (!seg.hint && last && !last.hint) last.text += seg.text;
    else out.push(seg);
  };
  if (tokens[0]!.start > 0) push({ text: source.slice(0, tokens[0]!.start) });
  let i = 0;
  while (i < tokens.length) {
    const match = candidates.find(
      (c) =>
        i + c.parts.length <= tokens.length && c.parts.every((p, k) => tokens[i + k]!.text === p),
    );
    const n = match ? match.parts.length : 1;
    const end = i + n < tokens.length ? tokens[i + n]!.start : source.length;
    const wordEnd = tokens[i + n - 1]!.end;
    if (match) {
      const word = source.slice(tokens[i]!.start, wordEnd);
      push({ text: word, hint: { ...match.info, word } });
      if (end > wordEnd) push({ text: source.slice(wordEnd, end) });
    } else {
      push({ text: source.slice(tokens[i]!.start, end) });
    }
    i += n;
  }
  return out;
}

type Scope = {
  hidden: ReadonlySet<string>;
  open: string | null;
  setOpen: (id: string | null) => void;
  baseLanguageTag: string;
};

const ScopeContext = createContext<Scope | null>(null);

/** Hints for one exercise. Any touch in the exercise outside a word closes the open hint. */
export function WordHintScope({
  hiddenTexts,
  baseLanguageTag,
  children,
  off,
}: {
  hiddenTexts: readonly string[];
  baseLanguageTag: string;
  children: ReactNode;
  /** No hints at all, as in a jump-ahead test (FR-102; T287). */
  off?: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const hidden = useMemo(() => new Set(hiddenTexts.map(nfc)), [hiddenTexts]);
  const value = useMemo(
    () => ({ hidden, open, setOpen, baseLanguageTag }),
    [hidden, open, baseLanguageTag],
  );
  if (off) return <>{children}</>;
  return (
    <ScopeContext.Provider value={value}>
      <View style={{ flex: 1 }} onTouchStart={() => open !== null && setOpen(null)}>
        {children}
      </View>
    </ScopeContext.Provider>
  );
}

/** Target-language text whose learning-item words can be tapped for a hint. Plain TargetText
 * outside a WordHintScope, or when no word has a hint. */
export function HintedText({
  id,
  text,
  profile,
  variant = 'targetL',
}: {
  /** Unique within the exercise, e.g. the item ID. */
  id: string;
  text: string;
  profile: LanguageProfile;
  variant?: TargetStyle;
}) {
  const scope = useContext(ScopeContext);
  const audio = useLessonAudio();
  const t = useT();
  const styles = useStyles(makeStyles);
  const [layout, setLayout] = useState<Record<number, { x: number; width: number }>>({});
  const segments = useMemo(
    () => (scope ? hintSegments(text, profile, audio.forms, scope.hidden) : []),
    [scope, text, profile, audio.forms],
  );
  if (!scope || !segments.some((s) => s.hint)) {
    return <TargetText text={text} profile={profile} variant={variant} />;
  }
  const openIndex = segments.findIndex((_, i) => scope.open === `${id}#${i}`);
  const open = openIndex >= 0 ? segments[openIndex]!.hint : undefined;
  const at = layout[openIndex];
  return (
    <View>
      <View style={[styles.row, { direction: profile.direction }]}>
        {segments.map((s, i) =>
          s.hint ? (
            <Pressable
              key={i}
              testID={`hint-word-${id}-${i}`}
              accessibilityRole="button"
              accessibilityLabel={t('exercises.hint.word', {
                word: s.hint.word,
                meaning: s.hint.meaning,
              })}
              onLayout={(e) => {
                const { x, width } = e.nativeEvent.layout;
                setLayout((l) => ({ ...l, [i]: { x, width } }));
              }}
              onPress={() => {
                scope.setOpen(`${id}#${i}`);
                audio.play(s.hint!.formItemId);
              }}
            >
              <TargetText text={s.text} profile={profile} variant={variant} style={styles.word} />
            </Pressable>
          ) : (
            <Text
              key={i}
              variant={variant}
              accessibilityLanguage={profile.screenReaderLang}
              style={{ writingDirection: profile.direction }}
            >
              {s.text}
            </Text>
          ),
        )}
      </View>
      {open ? (
        <WordHint
          testID={`hint-${id}`}
          meaning={open.meaning}
          languageTag={scope.baseLanguageTag}
          pointerAt={at ? at.x + at.width / 2 : 0}
          closeLabel={t('exercises.hint.close')}
          onClose={() => scope.setOpen(null)}
        />
      ) : null}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline' },
    word: {
      textDecorationLine: 'underline',
      textDecorationStyle: 'dotted',
      textDecorationColor: t.color.borderStrong,
    },
  });
