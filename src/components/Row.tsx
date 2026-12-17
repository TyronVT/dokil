import type { ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { hit, space } from '../theme/tokens';
import { Press } from './Press';
import { Txt } from './Txt';

type Props = {
  left?: ReactNode;
  title: string;
  detail?: string;
  right?: ReactNode | string;
  rightDetail?: string;
  onPress?: () => unknown;
};

export function Row({ left, title, detail, right, rightDetail, onPress }: Props) {
  // With large text the amount moves under the title, so neither is squeezed.
  const stacked = useWindowDimensions().fontScale > 1.3;
  const align = stacked ? 'flex-start' : 'flex-end';
  const end = (right || rightDetail) && (
    <View style={{ alignItems: align, flexShrink: 0, maxWidth: stacked ? '100%' : '60%' }}>
      {typeof right === 'string' ? <Txt v="bodyStrong" tab>{right}</Txt> : right}
      {rightDetail && <Txt v="caption" tone="text3" tab style={{ textAlign: stacked ? 'left' : 'right' }}>{rightDetail}</Txt>}
    </View>
  );
  const content = (
    <>
      {left}
      <View style={{ flex: 1 }}>
        <Txt v="bodyStrong" tab>{title}</Txt>
        {detail && <Txt v="caption" tone="text3">{detail}</Txt>}
        {stacked && end}
      </View>
      {!stacked && end}
    </>
  );
  const style = { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: hit.primary, paddingVertical: space.s } as const;
  const label = [title, detail, typeof right === 'string' && right, rightDetail].filter(Boolean).join(', ');
  if (onPress) return <Press accessibilityLabel={label} onPress={onPress} style={style}>{content}</Press>;
  // A control on the right must stay reachable on its own, so only plain rows read as one.
  const plain = !right || typeof right === 'string';
  return <View accessible={plain} accessibilityLabel={plain ? label : undefined} style={style}>{content}</View>;
}
