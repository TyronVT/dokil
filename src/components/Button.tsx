import type { LucideIcon } from 'lucide-react-native';
import { hit, radius, space, useTheme } from '../theme/tokens';
import { BusyIcon } from './BusyIcon';
import { Press } from './Press';
import { Txt } from './Txt';
import { useWork } from './useWork';

export type ButtonProps = {
  label: string;
  icon: LucideIcon;
  kind?: 'filled' | 'outlined' | 'quiet';
  /** Return the promise to lock the button and show the spinner until it settles. */
  onPress: () => unknown;
  busy?: boolean;
  disabled?: boolean;
  /** Takes an equal share of a row. */
  grow?: boolean;
  accessibilityLabel?: string;
};

export function Button({ label, icon, kind = 'filled', onPress, busy = false, disabled, grow, accessibilityLabel }: ButtonProps) {
  const t = useTheme();
  const { working, run } = useWork(onPress);
  const filled = kind === 'filled';
  return (
    <Press
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={run}
      busy={busy || working}
      disabled={disabled}
      style={[
        {
          minHeight: kind === 'quiet' ? hit.min : hit.primary,
          flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.s,
          paddingVertical: space.s, paddingHorizontal: grow ? space.s : space.l,
          borderRadius: radius.control,
        },
        filled && { backgroundColor: t.ink },
        kind === 'outlined' && { borderWidth: 1, borderColor: t.control },
        grow && { flexGrow: 1, flexShrink: 1, flexBasis: 0 },
      ]}>
      <BusyIcon icon={icon} busy={busy || working} size={20} color={filled ? t.onInk : t.text} />
      {/* One word shrinks instead of breaking in the middle, several words may take two lines first. */}
      <Txt
        v="button"
        tab
        tone={filled ? 'onInk' : 'text'}
        numberOfLines={label.includes(' ') ? 2 : 1}
        adjustsFontSizeToFit
        style={{ flexShrink: 1, textAlign: 'center' }}>
        {label}
      </Txt>
    </Press>
  );
}
