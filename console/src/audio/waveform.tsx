// The clip's waveform and, for a word clip trimmed from a carrier phrase, the cut view (spec 002
// T054; FR-024; docs/design/README.md "Waveform"; docs/design/console/AudioReview.dc.html). Clips
// are decoded with the Web Audio API and drawn as bars in the theme's colours: the take as played,
// and above it the untrimmed recording with the pause span and the cut marked. The picture is
// never the only description: a text line gives the recording's length, the pause span and the
// cut in seconds (contracts/console-ui.md "Accessibility").
import { Text } from '@soro/frontend/ui';
import { useStyles, type Theme } from '@soro/frontend/theme';
import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Take } from '../gateway/types.ts';
import { useConsoleT } from '../i18n/index.ts';
import { fonts } from '../ui/controls.tsx';

type Decode = (blob: Blob) => Promise<Float32Array | undefined>;

/** Decodes a clip to mono samples with the Web Audio API, where the browser has it. */
export const webAudioDecode: Decode = async (blob) => {
  const Ctx =
    typeof window !== 'undefined'
      ? ((window as unknown as { AudioContext?: typeof AudioContext }).AudioContext ?? undefined)
      : undefined;
  if (!Ctx) return undefined;
  const ctx = new Ctx();
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    return buf.getChannelData(0);
  } catch {
    return undefined;
  } finally {
    void ctx.close();
  }
};

/** Peak levels (0–1) of `samples` in `bars` equal slices, scaled to the loudest. */
export function peaks(samples: Float32Array, bars: number): number[] {
  const step = Math.max(1, Math.floor(samples.length / bars));
  const out: number[] = [];
  for (let b = 0; b < bars; b++) {
    let peak = 0;
    for (let i = b * step; i < Math.min(samples.length, (b + 1) * step); i++) {
      peak = Math.max(peak, Math.abs(samples[i]!));
    }
    out.push(peak);
  }
  const top = Math.max(...out, 1e-6);
  return out.map((p) => p / top);
}

const seconds = (n: number) => n.toFixed(2);
const BARS = 60;

export function Waveform({
  take,
  fetchMedia,
  decode = webAudioDecode,
  status,
}: {
  take: Take;
  fetchMedia: (url: string) => Promise<Blob | undefined>;
  decode?: Decode;
  /** Shown at the end of the caption line: the playback state in words. */
  status?: ReactNode;
}) {
  const t = useConsoleT();
  const styles = useStyles(makeStyles);
  const trim = take.trim;
  const [clip, setClip] = useState<number[]>();
  const [master, setMaster] = useState<number[]>();

  useEffect(() => {
    let live = true;
    setClip(undefined);
    setMaster(undefined);
    void (async () => {
      const [c, m] = await Promise.all([
        fetchMedia(take.clipUrl),
        trim && take.masterUrl ? fetchMedia(take.masterUrl) : undefined,
      ]);
      const [cs, ms] = await Promise.all([c ? decode(c) : undefined, m ? decode(m) : undefined]);
      if (!live) return;
      if (cs?.length) setClip(peaks(cs, BARS));
      if (ms?.length) setMaster(peaks(ms, BARS));
    })();
    return () => {
      live = false;
    };
  }, [take, trim, fetchMedia, decode]);

  return (
    <View style={styles.wave} testID="waveform">
      <View
        role="img"
        aria-label={trim ? t('console.audio.wave.label') : t('console.audio.wave.clip')}
        style={styles.tracks}
      >
        {trim ? (
          <View style={styles.masterBlock}>
            <Text style={styles.trackLabel} color="textMuted">
              {t('console.audio.wave.master')}
            </Text>
            <View style={styles.master}>
              <View
                style={[
                  styles.pause,
                  {
                    start: `${(trim.pauseStartSec / trim.sourceSeconds) * 100}%`,
                    width: `${((trim.pauseEndSec - trim.pauseStartSec) / trim.sourceSeconds) * 100}%`,
                  },
                ]}
              />
              <Bars levels={master} height={28} tone="borderStrong" />
              <View
                style={[styles.cut, { start: `${(trim.cutSec / trim.sourceSeconds) * 100}%` }]}
              />
            </View>
          </View>
        ) : null}
        <Bars levels={clip} height={56} tone="primary" />
      </View>
      <View style={styles.caption}>
        <Text style={styles.captionText} color="textMuted" testID="waveform-text">
          {trim
            ? t('console.audio.wave.text', {
                source: seconds(trim.sourceSeconds),
                start: seconds(trim.pauseStartSec),
                end: seconds(trim.pauseEndSec),
                cut: seconds(trim.cutSec),
              })
            : ''}
        </Text>
        {status}
      </View>
    </View>
  );
}

function Bars({
  levels,
  height,
  tone,
}: {
  levels?: number[];
  height: number;
  tone: 'primary' | 'borderStrong';
}) {
  const styles = useStyles(makeStyles);
  return (
    <View style={[styles.bars, { height }]}>
      {(levels ?? []).map((l, i) => (
        <View
          key={i}
          style={[
            styles.bar,
            tone === 'primary' ? styles.barPrimary : styles.barStrong,
            { height: Math.max(3, l * height) },
          ]}
        />
      ))}
    </View>
  );
}

const makeStyles = (t: Theme) => {
  const f = fonts(t);
  return StyleSheet.create({
    wave: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto', minWidth: 0, gap: t.space[2] },
    tracks: { gap: t.space[2] },
    masterBlock: { gap: t.space[1] },
    trackLabel: { fontFamily: f.semibold, fontSize: 12, lineHeight: 16 },
    master: { position: 'relative', justifyContent: 'center' },
    pause: {
      position: 'absolute',
      top: 0,
      bottom: 0,
      backgroundColor: t.color.accentSubtle,
      borderRadius: 4,
    },
    cut: { position: 'absolute', top: -2, bottom: -2, width: 2, backgroundColor: t.color.accent },
    bars: { flexDirection: 'row', alignItems: 'center', gap: 2 },
    bar: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, borderRadius: 2 },
    barPrimary: { backgroundColor: t.color.primary },
    barStrong: { backgroundColor: t.color.borderStrong },
    caption: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'space-between',
      gap: t.space[2],
    },
    captionText: { fontFamily: f.regular, fontSize: 13, lineHeight: 18, flexShrink: 1 },
  });
};
