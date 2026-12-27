// Text (T043, T221): all interface text. Styles come from the design system's type scale through
// useTheme() (docs/design/README.md "Typography"), and scale with the learner's text size
// (Dynamic Type): line heights scale in proportion and are never clamped, so layouts wrap.
// Target-language text uses TargetText instead, which picks a target-* style.
import { Text as RNText, type TextProps as RNTextProps } from 'react-native';
import { useTheme, type ColorToken, type TypographyToken } from './theme.tsx';

export type InterfaceStyle = Exclude<TypographyToken, `target${string}`>;

export type TextProps = RNTextProps & {
  variant?: TypographyToken;
  color?: ColorToken;
};

export function Text({ variant = 'body', color = 'text', style, ...rest }: TextProps) {
  const theme = useTheme();
  return (
    <RNText
      allowFontScaling
      {...rest}
      style={[theme.type[variant], { color: theme.color[color], textAlign: 'auto' }, style]}
    />
  );
}
