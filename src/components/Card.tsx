import type { ReactNode } from 'react';
import { View } from 'react-native';
import { radius, space, useTheme } from '../theme/tokens';
import { Press } from './Press';

type Props = { children: ReactNode; onPress?: () => unknown; dashed?: boolean; accessibilityLabel?: string };

export function Card({ children, onPress, dashed, accessibilityLabel }: Props) {
  const t = useTheme();
  const style = {
    padding: space.l, borderRadius: radius.card, borderWidth: 1, minHeight: 48,
    borderStyle: dashed ? 'dashed' : 'solid',
    borderColor: dashed ? t.control : t.line,
    backgroundColor: dashed ? 'transparent' : t.surface,
  } as const;
  if (!onPress) return <View accessible={!!accessibilityLabel} accessibilityLabel={accessibilityLabel} style={style}>{children}</View>;
  return <Press accessibilityLabel={accessibilityLabel} onPress={onPress} style={style}>{children}</Press>;
}
