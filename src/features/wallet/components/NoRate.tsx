import { DollarSign, RotateCw } from 'lucide-react-native';
import { useState } from 'react';
import { Notice } from '../../../components';
import { errorText } from '../../../lib/api';
import { useMe } from '../useMe';
import { updateProfile } from '../useProfileEdit';

/** Shown where an amount cannot be typed because there is no exchange rate. Dollars always work. */
export function NoRate({ onSwitch }: { onSwitch?: () => void }) {
  const { rate, loading, error, noRate, refetch } = useMe();
  const [problem, setProblem] = useState<string | null>(null);
  if (rate || loading || !error) return null;
  const toDollars = async () => {
    setProblem(null);
    try {
      await updateProfile({ currency: 'USD' });
      onSwitch?.();
    } catch (e) {
      setProblem(errorText(e));
    }
  };
  return (
    <Notice
      tone="danger"
      text={problem ?? error}
      action={noRate
        ? { label: 'Switch to US dollars', icon: DollarSign, onPress: toDollars }
        : { label: 'Try again', icon: RotateCw, onPress: refetch }}
    />
  );
}
