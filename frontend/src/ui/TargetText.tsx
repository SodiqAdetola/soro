// TargetText (T043, T221; FR-011, FR-030, FR-077): target-language text, always in one of the
// design system's target-* styles (bundled Noto typefaces that stack every mark). It sets the
// screen-reader language from the profile's `screenReaderLang` and shows the text exactly as
// given: it never strips, replaces or re-normalises tone marks or underdots. Content is already
// NFC (pack build).
import type { LanguageProfile } from '@soro/content-schema';
import { Text, type TextProps } from './Text.tsx';
import type { TypographyToken } from './theme.tsx';

export type TargetStyle = Extract<TypographyToken, `target${string}`>;

export type TargetTextProps = Omit<TextProps, 'children' | 'accessibilityLanguage' | 'variant'> & {
  text: string;
  profile: Pick<LanguageProfile, 'screenReaderLang' | 'direction'>;
  variant?: TargetStyle;
};

export function TargetText({
  text,
  profile,
  variant = 'targetL',
  style,
  ...rest
}: TargetTextProps) {
  return (
    <Text
      {...rest}
      variant={variant}
      accessibilityLanguage={profile.screenReaderLang}
      style={[{ writingDirection: profile.direction }, style]}
    >
      {text}
    </Text>
  );
}
