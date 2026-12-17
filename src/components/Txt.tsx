import { Text, type TextProps } from 'react-native';
import { side, tabular, type, useTheme } from '../theme/tokens';

export type TxtProps = TextProps & {
  v?: keyof typeof type;
  tone?: 'text' | 'text2' | 'text3' | 'danger' | 'onInk' | 'onSide';
  /** Equal-width digits. Use it for every amount, rate, countdown and code. */
  tab?: boolean;
};

// Large styles stop growing early, so one long word still fits a 320 dp screen.
const maxScale: Partial<Record<keyof typeof type, number>> = { amount: 1.3, title: 1.5 };

export function Txt({ v = 'body', tone = 'text', tab, style, ...rest }: TxtProps) {
  const t = useTheme();
  return (
    <Text
      maxFontSizeMultiplier={maxScale[v]}
      {...rest}
      style={[type[v], tab && tabular, { color: tone === 'onSide' ? side.onSide : t[tone] }, style]}
    />
  );
}
