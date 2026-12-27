// Bundled fonts (T219; spec FR-077; research A21). Every font the generated type styles use is
// registered here from the @expo-google-fonts packages, which hold the OFL font files
// (frontend/assets/fonts/LICENSES/). They ship inside the app, so nothing is fetched at runtime
// and offline lessons render identically. Each weight is its own family name, because React
// Native cannot reliably pick a weight of a custom font on iOS. Import per weight, so only the
// weights in use are bundled.
import { InstrumentSans_400Regular } from '@expo-google-fonts/instrument-sans/400Regular';
import { InstrumentSans_500Medium } from '@expo-google-fonts/instrument-sans/500Medium';
import { InstrumentSans_600SemiBold } from '@expo-google-fonts/instrument-sans/600SemiBold';
import { NotoSans_400Regular } from '@expo-google-fonts/noto-sans/400Regular';
import { NotoSans_500Medium } from '@expo-google-fonts/noto-sans/500Medium';
import { NotoSerifDisplay_500Medium } from '@expo-google-fonts/noto-serif-display/500Medium';
import { NotoSerifDisplay_600SemiBold } from '@expo-google-fonts/noto-serif-display/600SemiBold';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, type ReactNode } from 'react';
import type { FontName } from './theme.generated.ts';

/** Exactly the fonts theme.generated.ts lists: a missing or extra one is a type error. */
export const FONT_MODULES = {
  InstrumentSans_400Regular,
  InstrumentSans_500Medium,
  InstrumentSans_600SemiBold,
  NotoSans_400Regular,
  NotoSans_500Medium,
  NotoSerifDisplay_500Medium,
  NotoSerifDisplay_600SemiBold,
} satisfies Record<FontName, unknown>;

void SplashScreen.preventAutoHideAsync().catch(() => {});

/** Holds the splash screen until the fonts are ready. If loading fails, the app goes on with
 * system fonts rather than blocking a lesson. */
export function FontGate({ children }: { children: ReactNode }) {
  const [loaded, error] = useFonts(FONT_MODULES);
  const ready = loaded || !!error;
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync().catch(() => {});
  }, [ready]);
  return ready ? children : null;
}
