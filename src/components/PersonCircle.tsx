import { View } from 'react-native';
import { side as colors } from '../theme/tokens';
import { Txt } from './Txt';

type Props = { name: string; side: 'you' | 'them'; size?: number };

export function PersonCircle({ name, side, size = 44 }: Props) {
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? '?';
  const fontSize = Math.max(13, Math.round(size * 0.42));
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={name}
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors[side], alignItems: 'center', justifyContent: 'center' }}>
      {/* The circle has a fixed size and the full name is next to it or in the label. */}
      <Txt v="bodyStrong" tone="onSide" allowFontScaling={false} style={{ fontSize, lineHeight: Math.round(fontSize * 1.3) }}>
        {initial}
      </Txt>
    </View>
  );
}
