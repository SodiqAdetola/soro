// The feedback panel (T062; FR-015 to FR-018, FR-030, FR-031). It states the outcome, always
// shows the correct form, marks the affected words and characters with a shape and an icon (not
// colour alone), and gives each dimension its own heading with spoken-style descriptions such as
// "Missing high tone on the 2nd vowel of word 1". It is the design system's feedback sheet
// (T222; bundle.css `.so-feedback`; screens.md 5 and 9): a `-subtle` ground per outcome, top
// corners `radius-l`, the verdict with its icon, the correct form in `target-l`, one line per
// difference, and Continue. Its ground runs under the home indicator; its content is padded by
// the inset (FR-076). A spoken answer (T118; FR-023) also lists each expected word, recognised or
// not, with an icon and words (WordResults).
import { tokenize, type LanguageProfile } from '@soro/engine';
import { Fragment, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { useT, useTDynamic } from '../i18n/index.ts';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { useBottomInset } from '../ui/Screen.tsx';
import { STATUS_LOOK } from '../ui/StatusBadge.tsx';
import { Text } from '../ui/Text.tsx';
import { WordResults } from '../ui/WordResults.tsx';
import { useStyles, useTheme, type Theme } from '../ui/theme.tsx';
import { clustersOf, describeAll } from './describe.ts';
import type { Graded } from './grade.ts';

/** A triangle, decorative: the descriptions carry the meaning. */
const MARK_ICON = '\u25B2';
const LINE_PREFIX = `${MARK_ICON} `;
const PAIR_SEPARATOR = ' \u2014 ';

/** The correct form with affected words underlined and an icon after each; affected characters
 * get a double underline. Read by screen readers as the plain text, in the answer's language. */
function MarkedAnswer({ graded }: { graded: Graded }) {
  const styles = useStyles(makeStyles);
  const { color: c } = useTheme();
  const markColor = graded.outcome === 'incorrect' ? c.incorrect : c.accepted;
  const { matched, profile } = graded;
  const words = new Set(graded.wordsWithDifferences);
  const chars = new Set(graded.differences.map((d) => `${d.position.token}:${d.position.char}`));
  const tokens = tokenize(matched, profile);
  const parts: ReactElement[] = [];
  let at = 0;
  for (const tok of tokens) {
    if (tok.start > at)
      parts.push(<Fragment key={`g${at}`}>{matched.slice(at, tok.start)}</Fragment>);
    if (!words.has(tok.index)) {
      parts.push(<Fragment key={`w${tok.index}`}>{tok.text}</Fragment>);
    } else {
      parts.push(
        <Text
          key={`w${tok.index}`}
          testID={`feedback-word-${tok.index}`}
          style={[styles.affectedWord, { textDecorationColor: markColor }]}
        >
          {clustersOf(tok.text).map((c, i) =>
            chars.has(`${tok.index}:${i}`) ? (
              <Text key={i} testID={`feedback-char-${tok.index}-${i}`} style={styles.affectedChar}>
                {c}
              </Text>
            ) : (
              <Fragment key={i}>{c}</Fragment>
            ),
          )}
          <Text style={styles.icon} accessibilityElementsHidden importantForAccessibility="no">
            {MARK_ICON}
          </Text>
        </Text>,
      );
    }
    at = tok.end;
  }
  if (at < matched.length) parts.push(<Fragment key="tail">{matched.slice(at)}</Fragment>);
  return (
    <Text
      variant="targetL"
      testID="feedback-correct-form"
      accessibilityLabel={matched}
      accessibilityLanguage={profile.screenReaderLang}
      style={{ writingDirection: profile.direction }}
    >
      {parts}
    </Text>
  );
}

function PairList({
  pairs,
  profile,
}: {
  pairs: NonNullable<Graded['pairs']>;
  profile: LanguageProfile;
}) {
  const t = useT();
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.group}>
      <Text variant="bodyStrong" accessibilityRole="header">
        {t('feedback.pairsHeading')}
      </Text>
      {pairs.map((p, i) => (
        <Text
          key={i}
          accessibilityLabel={t('feedback.pair', { prompt: p.prompt, answer: p.answer })}
        >
          {p.prompt}
          {PAIR_SEPARATOR}
          <Text variant="targetTile" accessibilityLanguage={profile.screenReaderLang}>
            {p.answer}
          </Text>
        </Text>
      ))}
    </View>
  );
}

const SHEET = {
  correct: { ground: 'correctSubtle', tone: 'correct' },
  acceptedWithDifferences: { ground: 'correctSubtle', tone: 'correct' },
  incorrect: { ground: 'incorrectSubtle', tone: 'incorrect' },
} as const;

/** Only typos in the base language (T192): say to check the spelling, on the accepted sheet. */
const TYPO_LOOK = { icon: 'alert', fg: 'accepted' } as const;
const TYPO_SHEET = { ground: 'acceptedSubtle', tone: 'primary' } as const;

export function Feedback({
  graded,
  onContinue,
  onReport,
  reported,
}: {
  graded: Graded;
  onContinue: () => void;
  /** Opens "Report a problem" (T280; FR-098): on every answered exercise. */
  onReport?: () => void;
  /** A report about this exercise was saved. */
  reported?: boolean;
}) {
  const t = useT();
  const tKey = useTDynamic();
  const { color: c } = useTheme();
  const styles = useStyles(makeStyles);
  const bottom = useBottomInset();
  // A spoken answer's words are described by WordResults instead.
  const groups = graded.words ? [] : describeAll(graded, graded.profile, t, tKey);
  // Screen readers hear the same verdict that is shown (docs/design/README.md voice).
  // Only typos (no mark differences): say to check the spelling, not the marks (T192).
  const typoOnly =
    graded.outcome === 'acceptedWithDifferences' &&
    graded.differences.length === 0 &&
    (graded.typos?.length ?? 0) > 0;
  const status = t(
    typoOnly ? 'feedback.verdict.acceptedWithTypo' : `feedback.verdict.${graded.outcome}`,
  );
  const look = typoOnly ? TYPO_LOOK : STATUS_LOOK[graded.outcome];
  const sheet = typoOnly ? TYPO_SHEET : SHEET[graded.outcome];
  // Mark differences only: the fully marked form is a teaching note, shown and announced as one.
  const withMarks = graded.outcome === 'acceptedWithDifferences' && !typoOnly;
  const formLabel = t(withMarks ? 'feedback.withMarks' : 'feedback.correctForm');
  const summary = t(withMarks ? 'feedback.summaryWithMarks' : 'feedback.summary', {
    status,
    answer: graded.matched,
  });
  return (
    <View
      testID="feedback"
      accessibilityLiveRegion="polite"
      style={[
        styles.panel,
        { backgroundColor: c[sheet.ground], paddingBottom: styles.panel.paddingTop + bottom },
      ]}
    >
      <View accessible accessibilityLabel={summary} style={styles.verdict}>
        <Icon name={look.icon} color={look.fg} testID={`feedback-icon-${look.icon}`} />
        <Text variant="title" color={look.fg} testID="feedback-verdict">
          {status}
        </Text>
      </View>
      {graded.pairs ? (
        <PairList pairs={graded.pairs} profile={graded.profile} />
      ) : (
        <View style={styles.group}>
          <Text variant="label" color={look.fg}>
            {formLabel}
          </Text>
          <MarkedAnswer graded={graded} />
        </View>
      )}
      {graded.words && <WordResults words={graded.words} profile={graded.profile} />}
      {groups.map((g) => (
        <View key={g.labelKey} style={styles.group} testID={`feedback-dimension-${g.labelKey}`}>
          <Text variant="bodyStrong" accessibilityRole="header">
            {g.label}
          </Text>
          {g.lines.map((line, i) => (
            <Text key={i} variant="bodyS">
              <Text accessibilityElementsHidden importantForAccessibility="no">
                {LINE_PREFIX}
              </Text>
              {line}
            </Text>
          ))}
        </View>
      ))}
      <Button
        label={t('lesson.continue')}
        onPress={onContinue}
        testID="feedback-continue"
        tone={sheet.tone}
        block
      />
      {reported ? (
        <Text
          variant="bodyS"
          color="textMuted"
          accessibilityLiveRegion="polite"
          testID="report-saved"
        >
          {t('lesson.report.saved')}
        </Text>
      ) : onReport ? (
        <Button
          variant="ghost"
          icon="report"
          label={t('lesson.report.open')}
          onPress={onReport}
          testID="feedback-report"
        />
      ) : null}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    panel: {
      gap: t.space[3],
      paddingTop: t.space[6],
      paddingHorizontal: t.space[5],
      borderTopStartRadius: t.radius.l,
      borderTopEndRadius: t.radius.l,
    },
    verdict: { flexDirection: 'row', alignItems: 'center', gap: t.space[2] },
    group: { gap: t.space[1] },
    affectedWord: { textDecorationLine: 'underline', textDecorationStyle: 'solid' },
    // No bold: a weight the bundled target font lacks would fall back to a system font that
    // may not stack the marks. Affected characters get a double underline instead (iOS; a single
    // underline elsewhere), beside the word's underline and the triangle icon.
    affectedChar: { textDecorationLine: 'underline', textDecorationStyle: 'double' },
    icon: { fontSize: 12 },
  });
