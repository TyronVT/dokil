import { StyleSheet, View } from 'react-native';
import { QrCode, Txt } from '../../../components';
import { space } from '../../../theme/tokens';

/** The code to send, and the same link as a QR code. */
export function DealCode({ code, large }: { code: string; large?: boolean }) {
  return (
    <View style={styles.box}>
      <Txt
        v={large ? 'amount' : 'title'}
        tab
        selectable
        numberOfLines={1}
        adjustsFontSizeToFit
        accessibilityLabel={`Deal code ${code.split('').join(' ')}`}
      >
        {code}
      </Txt>
      <QrCode value={`dokil://deal/${code}`} size={large ? 240 : 200} label="Deal code for the payer's camera" />
    </View>
  );
}

const styles = StyleSheet.create({ box: { alignItems: 'center', gap: space.l } });
