// The cut view (spec 002 T054; FR-024; docs/design/README.md "Waveform"): a trimmed word clip's
// master above the trimmed clip, with the pause span and the cut marked, decoded with the Web
// Audio API and drawn on a canvas. It is never the only description: a text line gives the master's
// length, the pause span and the cut in seconds (contracts/console-ui.md "Accessibility").
import { Text } from '@soro/frontend/ui';
import { useStyles, useTheme, type Theme } from '@soro/frontend/theme';
import { createElement, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Take } from '../gateway/types.ts';
import { useConsoleT } from '../i18n/index.ts';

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

const seconds = (n: number) => n.toFixed(2);

function draw(
  canvas: HTMLCanvasElement | null,
  samples: Float32Array | undefined,
  colour: string,
  marks?: {
    pause: [number, number];
    cut: number;
    total: number;
    pauseColour: string;
    cutColour: string;
  },
) {
  const g = canvas?.getContext('2d');
  if (!canvas || !g || !samples) return;
  const { width, height } = canvas;
  g.clearRect(0, 0, width, height);
  if (marks) {
    g.fillStyle = marks.pauseColour;
    const x0 = (marks.pause[0] / marks.total) * width;
    const x1 = (marks.pause[1] / marks.total) * width;
    g.fillRect(x0, 0, x1 - x0, height);
  }
  g.strokeStyle = colour;
  g.beginPath();
  const step = Math.max(1, Math.floor(samples.length / width));
  for (let x = 0; x < width; x++) {
    let peak = 0;
    for (let i = x * step; i < Math.min(samples.length, (x + 1) * step); i++) {
      peak = Math.max(peak, Math.abs(samples[i]!));
    }
    g.moveTo(x, height / 2 - (peak * height) / 2);
    g.lineTo(x, height / 2 + (peak * height) / 2);
  }
  g.stroke();
  if (marks) {
    g.fillStyle = marks.cutColour;
    g.fillRect((marks.cut / marks.total) * width - 1, 0, 2, height);
  }
}

export function Waveform({
  take,
  fetchMedia,
  decode = webAudioDecode,
}: {
  take: Take;
  fetchMedia: (url: string) => Promise<Blob | undefined>;
  decode?: Decode;
}) {
  const t = useConsoleT();
  const theme = useTheme();
  const styles = useStyles(makeStyles);
  const master = useRef<HTMLCanvasElement | null>(null);
  const clip = useRef<HTMLCanvasElement | null>(null);
  const trim = take.trim;

  useEffect(() => {
    let live = true;
    if (!trim || !take.masterUrl) return;
    void (async () => {
      const [m, c] = await Promise.all([fetchMedia(take.masterUrl!), fetchMedia(take.clipUrl)]);
      const [ms, cs] = await Promise.all([m ? decode(m) : undefined, c ? decode(c) : undefined]);
      if (!live) return;
      draw(master.current, ms, theme.color.borderStrong, {
        pause: [trim.pauseStartSec, trim.pauseEndSec],
        cut: trim.cutSec,
        total: trim.sourceSeconds,
        pauseColour: theme.color.accentSubtle,
        cutColour: theme.color.accent,
      });
      draw(clip.current, cs, theme.color.primary);
    })();
    return () => {
      live = false;
    };
  }, [take, trim, fetchMedia, decode, theme]);

  if (!trim) return null;
  return (
    <View style={styles.wave} testID="waveform">
      <View role="img" aria-label={t('console.audio.wave.label')} style={styles.tracks}>
        <Text variant="label" color="textMuted">
          {t('console.audio.wave.master')}
        </Text>
        {createElement('canvas', {
          ref: master,
          width: 640,
          height: 64,
          style: styles.canvas,
          'aria-hidden': true,
        })}
        <Text variant="label" color="textMuted">
          {t('console.audio.wave.clip')}
        </Text>
        {createElement('canvas', {
          ref: clip,
          width: 640,
          height: 64,
          style: styles.canvas,
          'aria-hidden': true,
        })}
      </View>
      <Text variant="bodyS" color="textMuted" testID="waveform-text">
        {t('console.audio.wave.text', {
          source: seconds(trim.sourceSeconds),
          start: seconds(trim.pauseStartSec),
          end: seconds(trim.pauseEndSec),
          cut: seconds(trim.cutSec),
        })}
      </Text>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    wave: { gap: t.space[1] },
    tracks: { gap: t.space[1] },
    canvas: {
      width: '100%',
      height: 64,
      backgroundColor: t.color.surfaceSunken,
      borderRadius: t.radius.m,
    } as never,
  });
