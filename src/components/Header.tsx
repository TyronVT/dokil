import { router } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { hit, space } from '../theme/tokens';
import { IconButton } from './IconButton';
import { Txt } from './Txt';

export type HeaderProps = { title?: string; back?: boolean | (() => void); right?: ReactNode };

// A screen opened from a link has nothing behind it, so Back goes Home.
const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

export function Header({ title, back, right }: HeaderProps) {
  return (
    <View
      style={{
        flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: hit.primary,
        paddingRight: space.screen, paddingLeft: back ? space.s : space.screen, paddingVertical: space.xs,
      }}>
      {back && <IconButton icon={ArrowLeft} label="Back" onPress={back === true ? goBack : back} />}
      <View style={{ flex: 1 }}>
        {title && <Txt v="title" accessibilityRole="header">{title}</Txt>}
      </View>
      {right}
    </View>
  );
}
