import { router } from 'expo-router';
import { ArrowRight, HandCoins } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Keypad, Screen, Txt, TypedAmount } from '../../components';
import { local, shortBy, typedUsdc } from '../../features/pay/components';
import { NoRate } from '../../features/wallet/components/NoRate';
import { useMe } from '../../features/wallet/useMe';
import { decimals, money } from '../../lib/money';
import { space } from '../../theme/tokens';

export default function SendAmount() {
  const { profile, balance, rate } = useMe();
  const [value, setValue] = useState('');
  const currency = profile?.currency ?? 'USD';
  const amount = Number(value) || 0;
  const short = rate && amount > 0 ? shortBy(typedUsdc(amount, balance, currency, rate), balance, currency, rate) : null;
  const have = balance === null ? null : local(balance, currency, rate);

  return (
    <Screen
      title="Send"
      back
      footer={
        <Button
          label="Next"
          icon={ArrowRight}
          disabled={amount <= 0 || !rate || !!short}
          onPress={() => router.push({ pathname: '/send/touch', params: { amount: value } })}
        />
      }
    >
      <View style={styles.amount}>
        <TypedAmount value={value} currency={currency} />
        <View style={styles.under} accessibilityLiveRegion="polite">
          {short
            ? <Txt tab tone="danger" style={styles.center}>{short}</Txt>
            : have && <Txt tab tone="text3" style={styles.center}>Balance {money(have.value, have.currency)}</Txt>}
        </View>
        {/* The same number in another currency is a different amount, so it is typed again. */}
        <NoRate onSwitch={() => setValue('')} />
        <Button kind="quiet" label="They set the amount" icon={HandCoins} onPress={() => router.push('/send/touch')} />
      </View>
      <Keypad value={value} onChange={setValue} decimals={decimals(currency)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  amount: { gap: space.s, paddingTop: space.xl, paddingBottom: space.l },
  under: { minHeight: 48 }, // two lines, so the keypad does not move when the message changes
  center: { textAlign: 'center' },
});
