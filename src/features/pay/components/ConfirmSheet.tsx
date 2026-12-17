import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { Amount, Button, Notice, PersonCircle, Sheet, Txt } from '../../../components';
import { usdc as usdcText } from '../../../lib/money';
import { space } from '../../../theme/tokens';
import { local } from './local';

type Props = {
  open: boolean;
  /** The other person's name. */
  person: string;
  /** The item, for a deal. */
  title?: string;
  usdc: number;
  currency: string;
  /** USD per 1 unit of `currency`. */
  rate: number | null;
  detail: string;
  action: string;
  icon: LucideIcon;
  onConfirm: () => void | Promise<unknown>;
  onClose: () => void;
  error?: string | null;
  busy?: boolean;
  disabled?: boolean;
};

/** The last look before money moves. It cannot be closed while `busy`. */
export function ConfirmSheet({
  open, person, title, usdc, currency, rate, detail, action, icon, onConfirm, onClose, error, busy, disabled,
}: Props) {
  const shown = local(usdc, currency, rate);
  return (
    <Sheet open={open} onClose={onClose} locked={busy}>
      <View style={styles.person}>
        <PersonCircle name={person} side="them" />
        <Txt v="heading" style={styles.name} accessibilityRole="header">{person}</Txt>
      </View>
      <View style={styles.money}>
        {title ? <Txt v="bodyStrong" style={styles.center}>{title}</Txt> : null}
        <Amount value={shown.value} currency={shown.currency} sub={usdcText(usdc)} />
        <Txt tone="text2" style={styles.center}>{detail}</Txt>
      </View>
      {error ? <View style={styles.error}><Notice tone="danger" text={error} /></View> : null}
      <Button label={action} icon={icon} onPress={onConfirm} busy={busy} disabled={disabled} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  person: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  name: { flex: 1 },
  center: { textAlign: 'center' },
  money: { gap: space.xs, marginTop: space.xl, marginBottom: space.xl },
  error: { marginBottom: space.l },
});
