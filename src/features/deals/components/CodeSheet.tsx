import { router } from 'expo-router';
import { ArrowRight } from 'lucide-react-native';
import { useRef, useState, type ComponentRef } from 'react';
import { View, type TextInput } from 'react-native';
import { Button, Field, Sheet, Txt } from '../../../components';
import { space } from '../../../theme/tokens';

/** Opens a deal from its code, or from its whole link when that is what was pasted. */
export function CodeSheet({ open, onClose, initial = '' }: { open: boolean; onClose: () => void; initial?: string }) {
  const field = useRef<ComponentRef<typeof TextInput>>(null);
  const [typed, setTyped] = useState(initial);
  const code = (typed.trim().split('/').pop() ?? '').replace(/[^a-z0-9]/gi, '').toUpperCase();
  const ready = code.length === 6;
  const go = () => {
    if (!ready) return;
    onClose();
    router.push({ pathname: '/deal/[code]', params: { code } });
  };
  return (
    <Sheet open={open} onClose={onClose} onShow={() => field.current?.focus()}>
      <View style={{ gap: space.xl }}>
        <Txt v="heading" accessibilityRole="header">Open a deal</Txt>
        <Field
          ref={field}
          label="Deal code"
          hint="The seller has it. It is 6 letters and numbers"
          value={typed}
          onChangeText={setTyped}
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          returnKeyType="go"
          onSubmitEditing={go}
        />
        <Button label="Open deal" icon={ArrowRight} disabled={!ready} onPress={go} />
      </View>
    </Sheet>
  );
}
