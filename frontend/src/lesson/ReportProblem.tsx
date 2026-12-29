// "Report a problem" (T280; FR-098; docs/design/README.md "ReportProblemSheet"; screens.md 20). It
// opens from the feedback panel once an exercise is answered (decided 2026-12-05). The sheet lists
// the four reasons, then shows exactly what will be sent (the reason, the lesson and exercise and,
// for a typed exercise, the answer as typed), says that a sent report can't be linked to the
// learner, and sends only on "Send report". Cancel sends nothing. At the device's daily limit it
// says so and nothing is queued. The attempt is never changed.
import { useEffect, useState } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import {
  REPORT_REASONS,
  reportPayload,
  type ReportPayload,
  type ReportReason,
} from './report-payload.ts';
import type { ReportSink } from './runner/ports.ts';
import { Button } from '../ui/Button.tsx';
import { ChoiceOption } from '../ui/ChoiceOption.tsx';
import { InfoCard } from '../ui/InfoCard.tsx';
import { useBottomInset } from '../ui/Screen.tsx';
import { TargetText } from '../ui/TargetText.tsx';
import { Text } from '../ui/Text.tsx';
import { useStyles, type Theme } from '../ui/theme.tsx';
import type { LanguageProfile } from '@soro/content-schema';

export type ReportTarget = {
  base: Omit<ReportPayload, 'reportId' | 'reason' | 'typedAnswer'>;
  input: { kind: 'typed' | 'tiles' | 'selected' | 'spoken'; value?: string };
  /** For showing the typed answer in its language. */
  answerProfile: Pick<LanguageProfile, 'screenReaderLang' | 'direction'>;
  /** How the lesson and exercise are named on screen, e.g. "Lesson 2", "Exercise 3 of 12". */
  lessonLabel: string;
  exerciseLabel: string;
};

export function ReportProblemSheet({
  sink,
  target,
  onClose,
  onQueued,
}: {
  /** Where the report goes: the device's outbox in the app (001 FR-098). */
  sink: ReportSink;
  target: ReportTarget;
  onClose: () => void;
  onQueued: () => void;
}) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const bottom = useBottomInset();
  const [reason, setReason] = useState<ReportReason>();
  const [left, setLeft] = useState<number>();
  // One payload per opening of the sheet: what it shows is what is queued.
  const [payloads] = useState(
    () => new Map(REPORT_REASONS.map((r) => [r, reportPayload(target.base, r, target.input)])),
  );
  useEffect(() => {
    let live = true;
    void sink.leftToday().then((n) => live && setLeft(n));
    return () => {
      live = false;
    };
  }, [sink]);
  const payload = reason ? payloads.get(reason)! : undefined;
  const send = async () => {
    if (!payload) return;
    const r = await sink.queue(payload);
    if (r === 'limit') return setLeft(0);
    onQueued();
  };
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View
          style={[styles.sheet, { paddingBottom: styles.sheet.paddingBottom + bottom }]}
          testID="report-sheet"
        >
          <Text variant="title" accessibilityRole="header">
            {t('lesson.report.title')}
          </Text>
          {left === 0 ? (
            <>
              <InfoCard
                title={t('lesson.report.limitTitle')}
                body={t('lesson.report.limitBody')}
                testID="report-limit"
              />
              <Button label={t('lesson.report.close')} onPress={onClose} />
            </>
          ) : (
            <>
              <ScrollView contentContainerStyle={styles.content}>
                <Text variant="label" color="textMuted">
                  {t('lesson.report.reasonsLabel')}
                </Text>
                <View accessibilityRole="radiogroup" style={styles.reasons}>
                  {REPORT_REASONS.map((r, i) => (
                    <ChoiceOption
                      key={r}
                      index={i + 1}
                      label={t(`lesson.report.reason.${r}`)}
                      languageTag=""
                      target={false}
                      state={reason === r ? 'selected' : 'idle'}
                      disabled={false}
                      onPress={() => setReason(r)}
                      testID={`report-reason-${r}`}
                    />
                  ))}
                </View>
                {payload ? (
                  <View style={styles.preview} testID="report-preview">
                    <Text variant="bodyStrong">{t('lesson.report.whatSent')}</Text>
                    <Field
                      name={t('lesson.report.fieldReason')}
                      value={t(`lesson.report.reason.${payload.reason}`)}
                    />
                    <Field name={t('lesson.report.fieldLesson')} value={target.lessonLabel} />
                    <Field name={t('lesson.report.fieldExercise')} value={target.exerciseLabel} />
                    {payload.typedAnswer !== null ? (
                      <View>
                        <Text variant="label" color="textMuted">
                          {t('lesson.report.fieldAnswer')}
                        </Text>
                        <TargetText
                          text={payload.typedAnswer}
                          profile={target.answerProfile}
                          variant="targetBody"
                          testID="report-answer"
                        />
                      </View>
                    ) : null}
                  </View>
                ) : null}
                <Text variant="bodyS" color="textMuted">
                  {t('lesson.report.note')}
                </Text>
              </ScrollView>
              <Button
                label={t('lesson.report.send')}
                disabled={!payload}
                onPress={() => void send()}
              />
              <Button variant="ghost" label={t('lesson.report.cancel')} onPress={onClose} />
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

function Field({ name, value }: { name: string; value: string }) {
  return (
    <View>
      <Text variant="label" color="textMuted">
        {name}
      </Text>
      <Text>{value}</Text>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    backdrop: { flex: 1, justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: t.color.surface,
      borderTopStartRadius: t.radius.l,
      borderTopEndRadius: t.radius.l,
      borderTopWidth: 1,
      borderColor: t.color.border,
      paddingTop: t.space[6],
      paddingHorizontal: t.space[5],
      paddingBottom: t.space[5],
      gap: t.space[3],
      maxHeight: '90%',
    },
    content: { gap: t.space[3] },
    reasons: { gap: t.space[2] },
    preview: {
      backgroundColor: t.color.surfaceSunken,
      borderRadius: t.radius.m,
      paddingVertical: t.space[3],
      paddingHorizontal: t.space[4],
      gap: t.space[2],
    },
  });
