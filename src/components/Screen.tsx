import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { space, useTheme } from '../theme/tokens';
import { Header, type HeaderProps } from './Header';
import { useBottom } from './useBottom';

type Props = HeaderProps & { footer?: ReactNode; scroll?: boolean; children?: ReactNode };

export function Screen({ title, back, right, footer, scroll = true, children }: Props) {
  const t = useTheme();
  const { top } = useSafeAreaInsets();
  const bottom = useBottom();
  const under = footer ? space.l : bottom + space.l;
  return (
    <View style={{ flex: 1, backgroundColor: t.bg, paddingTop: top }}>
      {(title || back || right) && <Header title={title} back={back} right={right} />}
      {scroll ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          style={{ flex: 1 }}
          contentContainerStyle={{ flexGrow: 1, paddingHorizontal: space.screen, paddingTop: space.s, paddingBottom: under }}>
          {children}
        </ScrollView>
      ) : (
        <View style={{ flex: 1, paddingHorizontal: space.screen, paddingBottom: under }}>{children}</View>
      )}
      {footer && (
        <View style={{ gap: space.s, paddingHorizontal: space.screen, paddingTop: space.m, paddingBottom: bottom + space.m }}>
          {footer}
        </View>
      )}
    </View>
  );
}
