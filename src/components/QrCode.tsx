import { View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { radius, side } from '../theme/tokens';

/** Dark on white in both themes, because many scanners cannot read the reverse. */
export function QrCode({ value, size = 240, label }: { value: string; size?: number; label: string }) {
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={{ width: size, height: size, borderRadius: radius.card, overflow: 'hidden', backgroundColor: '#FFFFFF' }}>
      {/* 16% on each side is the 4 modules a scanner needs, for any text over 14 characters. */}
      <QRCode value={value} size={size} color={side.onSide} backgroundColor="#FFFFFF" quietZone={Math.ceil(size * 0.16)} />
    </View>
  );
}
