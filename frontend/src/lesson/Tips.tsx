// The Tip sheet (T206; FR-072; docs/design/README.md "TipSheet"). A short explanation that rises
// from the bottom like the feedback sheet: each Tip's title, its explanation blocks, and its
// target-language examples in TargetText. It is dismissible in one tap (the close button, the
// "Got it" button, or the system back gesture), never blocks an exercise, and with Reduce Motion
// on it cross-fades instead of sliding. A Tip whose title or any block item is withdrawn is
// hidden (FR-013). An example with audio has a play button when the caller supplies `mediaUri`
// (the installed pack's files); it plays through the audio service (T107; decided 2026-11-29),
// one clip at a time, and replays from the start on every press.
import type { ContentItem, LanguageProfile, Tip } from '@soro/content-schema';
import { tipItemRefs } from '@soro/content-schema';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Modal, ScrollView, StyleSheet, View } from 'react-native';
import { useT } from '../i18n/index.ts';
import { useClipPlayer } from './audio.ts';
import { Button } from '../ui/Button.tsx';
import { IconButton } from '../ui/IconButton.tsx';
import { useBottomInset } from '../ui/Screen.tsx';
import { TargetText } from '../ui/TargetText.tsx';
import { Text } from '../ui/Text.tsx';
import { useStyles, type Theme } from '../ui/theme.tsx';

/** Tips that can be shown: every item they reference is present and not withdrawn. */
export function visibleTips(
  tips: readonly Tip[],
  items: ReadonlyMap<string, ContentItem>,
  withdrawn: ReadonlySet<string>,
): Tip[] {
  return tips.filter((t) => tipItemRefs(t).every((id) => items.has(id) && !withdrawn.has(id)));
}

export type TipSheetProps = {
  visible: boolean;
  tips: readonly Tip[];
  items: ReadonlyMap<string, ContentItem>;
  target: Pick<LanguageProfile, 'screenReaderLang' | 'direction'>;
  base: Pick<LanguageProfile, 'screenReaderLang' | 'direction'>;
  onClose: () => void;
  /** The file URI of an audio item inside the installed pack. Without it, examples are text
   * only. */
  mediaUri?: (item: ContentItem) => string | undefined;
};

function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((r) => live && setReduce(r))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => {
      live = false;
      sub?.remove();
    };
  }, []);
  return reduce;
}

export function TipSheet({ visible, tips, items, target, base, onClose, mediaUri }: TipSheetProps) {
  const t = useT();
  const styles = useStyles(makeStyles);
  const bottom = useBottomInset();
  const reduceMotion = useReduceMotion();
  const play = useClipPlayer();
  const audioUri = (id: string | undefined) => {
    const item = id === undefined ? undefined : items.get(id);
    return item?.kind === 'audio' && mediaUri ? mediaUri(item) : undefined;
  };
  const text = (id: string) => items.get(id)?.text ?? '';
  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? 'fade' : 'slide'}
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View
          style={[styles.sheet, { paddingBottom: styles.sheet.paddingBottom + bottom }]}
          testID="tip-sheet"
        >
          <View style={styles.head}>
            <Text variant="title" accessibilityRole="header" style={styles.flex}>
              {t('tips.title')}
            </Text>
            <IconButton
              icon="close"
              accessibilityLabel={t('tips.close')}
              onPress={onClose}
              testID="tip-close"
            />
          </View>
          <ScrollView contentContainerStyle={styles.content}>
            {tips.map((tip) => (
              <View key={tip.tipId} style={styles.tip} testID={`tip-${tip.tipId}`}>
                <Text
                  variant="bodyStrong"
                  accessibilityRole="header"
                  accessibilityLanguage={base.screenReaderLang}
                >
                  {text(tip.titleItemId)}
                </Text>
                {tip.blocks.map((b, i) =>
                  b.kind === 'explanation' ? (
                    <Text key={i} accessibilityLanguage={base.screenReaderLang}>
                      {text(b.itemId)}
                    </Text>
                  ) : (
                    <View key={i} style={styles.example}>
                      <TargetText
                        text={text(b.itemId)}
                        profile={target}
                        variant="targetBody"
                        style={styles.flex}
                      />
                      {audioUri(b.audioItemId) ? (
                        <IconButton
                          icon="play"
                          color="link"
                          accessibilityLabel={t('tips.play')}
                          onPress={() => play(audioUri(b.audioItemId))}
                          testID={`tip-play-${b.audioItemId}`}
                        />
                      ) : null}
                    </View>
                  ),
                )}
              </View>
            ))}
          </ScrollView>
          <Button label={t('tips.done')} onPress={onClose} />
        </View>
      </View>
    </Modal>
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
      gap: t.space[4],
      maxHeight: '85%',
    },
    head: { flexDirection: 'row', alignItems: 'center', gap: t.space[2] },
    flex: { flex: 1 },
    content: { gap: t.space[5] },
    tip: { gap: t.space[3] },
    example: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: t.space[3],
      backgroundColor: t.color.surfaceSunken,
      borderRadius: t.radius.m,
      paddingVertical: t.space[3],
      paddingHorizontal: t.space[4],
    },
  });
