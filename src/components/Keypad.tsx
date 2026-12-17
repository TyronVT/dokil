import { Delete } from 'lucide-react-native';
import { View } from 'react-native';
import { radius, useTheme } from '../theme/tokens';
import { typeKey } from './amountText';
import { Press } from './Press';
import { Txt } from './Txt';

const ROWS = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['.', '0', 'back']];
const NAMES: Record<string, string> = { '.': 'Point', back: 'Delete' };

type Props = { value: string; onChange: (v: string) => void; decimals?: number };

export function Keypad({ value, onChange, decimals = 2 }: Props) {
  const t = useTheme();
  return (
    <View>
      {ROWS.map((row) => (
        <View key={row[0]} style={{ flexDirection: 'row' }}>
          {row.map((key) =>
            key === '.' && decimals === 0 ? (
              <View key={key} style={{ flex: 1 }} />
            ) : (
              <Press
                key={key}
                accessibilityLabel={NAMES[key] ?? key}
                onPress={() => onChange(typeKey(value, key, decimals))}
                onLongPress={key === 'back' ? () => onChange('') : undefined}
                style={{ flex: 1, height: 64, borderRadius: radius.control, alignItems: 'center', justifyContent: 'center' }}>
                {key === 'back' ? <Delete size={24} color={t.text} strokeWidth={1.5} /> : <Txt v="title" tab>{key}</Txt>}
              </Press>
            ),
          )}
        </View>
      ))}
    </View>
  );
}
