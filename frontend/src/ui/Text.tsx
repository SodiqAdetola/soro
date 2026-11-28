// Text (T043): all interface text. Scales with the user's text-size setting (dynamic type) and
// takes its style from the type tokens.
import { Text as RNText, type TextProps as RNTextProps } from 'react-native';
import { color as colors, type ColorToken, type TypeToken, type as typeScale } from './tokens.ts';

export type TextProps = RNTextProps & { variant?: TypeToken; color?: ColorToken };

export function Text({ variant = 'body', color = 'text', style, ...rest }: TextProps) {
  return (
    <RNText
      allowFontScaling
      {...rest}
      style={[typeScale[variant], { color: colors[color], textAlign: 'auto' }, style]}
    />
  );
}
