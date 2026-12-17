import type { LucideIcon } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Keypad, Sheet, Txt, TypedAmount } from '../../../components';
import { decimals } from '../../../lib/money';
import { space } from '../../../theme/tokens';

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  currency: string;
  action: string;
  icon: LucideIcon;
  /** Why this amount cannot be used, or null. */
  problem?: (amount: number) => string | null;
  onAmount: (amount: number) => void;
};

/** Types an amount on top of a touch screen. What was typed stays when the sheet is closed. */
export function AmountSheet({ open, onClose, title, currency, action, icon, problem, onAmount }: Props) {
  const [value, setValue] = useState('');
  const amount = Number(value) || 0;
  const wrong = amount > 0 ? problem?.(amount) : null;
  return (
    <Sheet open={open} onClose={onClose}>
      <Txt v="heading" accessibilityRole="header">{title}</Txt>
      <View style={styles.amount}>
        <TypedAmount value={value} currency={currency} />
        {wrong ? <Txt tone="danger" tab accessibilityLiveRegion="polite" style={styles.wrong}>{wrong}</Txt> : null}
      </View>
      <Keypad value={value} onChange={setValue} decimals={decimals(currency)} />
      <View style={styles.action}>
        <Button label={action} icon={icon} disabled={amount <= 0 || !!wrong} onPress={() => onAmount(amount)} />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  amount: { paddingVertical: space.l, gap: space.s },
  wrong: { textAlign: 'center' },
  action: { marginTop: space.m },
});
