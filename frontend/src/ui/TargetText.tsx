// TargetText (T043; FR-011, FR-030): target-language text. It sets the screen-reader language
// from the profile's `screenReaderLang` and shows the text exactly as given: it never strips,
// replaces or re-normalises tone marks or underdots. Content is already NFC (pack build).
import type { LanguageProfile } from '@soro/content-schema';
import { Text, type TextProps } from './Text.tsx';

export type TargetTextProps = Omit<TextProps, 'children' | 'accessibilityLanguage'> & {
  text: string;
  profile: Pick<LanguageProfile, 'screenReaderLang' | 'direction'>;
};

export function TargetText({ text, profile, variant = 'target', style, ...rest }: TargetTextProps) {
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
