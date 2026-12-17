import type { LucideIcon } from 'lucide-react-native';
import { hit, radius, useTheme } from '../theme/tokens';
import { BusyIcon } from './BusyIcon';
import { Press } from './Press';
import { useWork } from './useWork';

type Props = { icon: LucideIcon; label: string; onPress: () => unknown; busy?: boolean; disabled?: boolean };

export function IconButton({ icon, label, onPress, busy = false, disabled }: Props) {
  const t = useTheme();
  const { working, run } = useWork(onPress);
  return (
    <Press
      accessibilityLabel={label}
      onPress={run}
      busy={busy || working}
      disabled={disabled}
      style={{ width: hit.min, height: hit.min, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' }}>
      <BusyIcon icon={icon} busy={busy || working} size={24} color={t.text} />
    </Press>
  );
}
