// The course preview's lesson list (spec 002 T090; US8): every unit's lessons, in course order.
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { Link } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider.tsx';
import type { Result } from '../gateway/bridge.ts';
import type { PreviewOutline } from '../gateway/types.ts';
import { useConsoleT } from '../i18n/index.ts';
import { ErrorState, Loading } from '../ui/states.tsx';

export function PreviewCourse({ courseId }: { courseId: string }) {
  const t = useConsoleT();
  const { review } = useAuth();
  const styles = useStyles(makeStyles);
  const [outline, setOutline] = useState<Result<PreviewOutline>>();
  const load = useCallback(
    () => void review.previewOutline(courseId).then(setOutline),
    [review, courseId],
  );
  useEffect(load, [load]);
  if (!outline) return <Loading />;
  if (!outline.outcome.ok || !outline.outcome.data)
    return <ErrorState errors={outline.outcome.errors} onRetry={load} />;
  const sections = [...outline.outcome.data.outline.sections].sort((a, b) => a.order - b.order);
  return (
    <View style={styles.page}>
      <Text variant="title" role="heading">
        {t('console.preview.title', { courseId })}
      </Text>
      <Text color="textMuted">{t('console.preview.intro')}</Text>
      {sections.flatMap((s) =>
        [...s.units]
          .sort((a, b) => a.order - b.order)
          .map((u) => (
            <View
              key={u.unitId}
              role="group"
              aria-label={t('console.preview.unit', { unitId: u.unitId })}
              style={styles.unit}
            >
              <Text variant="bodyStrong">{t('console.preview.unit', { unitId: u.unitId })}</Text>
              {u.lessons.map((l) => (
                <Link
                  key={l}
                  href={`/c/${encodeURIComponent(courseId)}/preview/${encodeURIComponent(l)}?unit=${encodeURIComponent(u.unitId)}`}
                  style={styles.link}
                >
                  <Text color="link">{t('console.preview.lesson', { lessonId: l })}</Text>
                </Link>
              ))}
            </View>
          )),
      )}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    page: { gap: t.space[4] },
    unit: { gap: t.space[1] },
    link: { minHeight: 24, justifyContent: 'center' },
  });
