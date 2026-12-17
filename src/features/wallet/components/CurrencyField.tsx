import { useState } from 'react';
import { View } from 'react-native';
import { Field, Row, Sheet, Txt } from '../../../components';
import { CURRENCIES } from '../../../lib/money';
import { space } from '../../../theme/tokens';

export function CurrencyField({ value, onChange }: { value: string; onChange: (code: string) => unknown }) {
  const [open, setOpen] = useState(false);
  const chosen = CURRENCIES.find((c) => c.code === value);
  return (
    <>
      <Field
        label="Currency"
        value={chosen ? `${chosen.name} (${chosen.sign})` : value}
        hint="Amounts are shown in this currency"
        onPress={() => setOpen(true)}
      />
      <Sheet open={open} onClose={() => setOpen(false)}>
        <View style={{ gap: space.s }}>
          <Txt v="heading" accessibilityRole="header">Currency</Txt>
          {CURRENCIES.map((c) => (
            <Row
              key={c.code}
              title={c.name}
              detail={`${c.code}, ${c.sign}`}
              rightDetail={c.code === value ? 'Selected' : undefined}
              onPress={() => {
                setOpen(false);
                if (c.code !== value) onChange(c.code);
              }}
            />
          ))}
        </View>
      </Sheet>
    </>
  );
}
