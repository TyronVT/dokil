import { ChevronDown } from 'lucide-react-native';
import { useState, type ComponentRef, type Ref } from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';
import { hit, radius, space, tabular, type, useTheme } from '../theme/tokens';
import { FadeIn } from './FadeIn';
import { Press } from './Press';
import { Txt } from './Txt';

export type FieldProps = Omit<TextInputProps, 'onPress'> & {
  ref?: Ref<ComponentRef<typeof TextInput>>;
  label: string;
  value: string;
  error?: string | null;
  hint?: string;
  /** Makes it a button that looks like a field, for pickers. */
  onPress?: () => unknown;
};

export function Field({ label, value, error, hint, onPress, placeholder, style, onFocus, onBlur, ...input }: FieldProps) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  const box = {
    minHeight: hit.primary, paddingHorizontal: space.l, paddingVertical: space.m,
    borderWidth: 1, borderRadius: radius.control, backgroundColor: t.surface,
    borderColor: error ? t.danger : focused ? t.text : t.control,
  };
  return (
    <View style={{ gap: space.s }}>
      <Txt v="caption" tone="text2">{label}</Txt>
      {onPress ? (
        <Press
          accessibilityLabel={`${label}, ${value || placeholder || 'not set'}`}
          accessibilityHint={error ?? hint}
          onPress={onPress}
          style={[box, { flexDirection: 'row', alignItems: 'center', gap: space.s }]}>
          <Txt tone={value ? 'text' : 'text3'} tab style={{ flex: 1 }}>{value || placeholder}</Txt>
          <ChevronDown size={20} color={t.text3} strokeWidth={1.5} />
        </Press>
      ) : (
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          placeholderTextColor={t.text3}
          selectionColor={t.control}
          cursorColor={t.text}
          {...input}
          value={value}
          placeholder={placeholder}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          // A line height on an Android input moves the text off centre.
          style={[box, tabular, { fontFamily: type.body.fontFamily, fontSize: type.body.fontSize, color: t.text }, style]}
        />
      )}
      {error ? (
        <FadeIn key={error} accessibilityLiveRegion="polite"><Txt v="caption" tone="danger">{error}</Txt></FadeIn>
      ) : (
        hint && <Txt v="caption" tone="text3">{hint}</Txt>
      )}
    </View>
  );
}
