import { useEffect, type ReactNode } from 'react';
import type { ViewProps } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { FADE_IN } from '../theme/motion';

/** Fades in when it appears. Only for messages, never for screen content. */
export function FadeIn({ style, ...rest }: ViewProps & { children: ReactNode }) {
  const shown = useSharedValue(0);
  useEffect(() => {
    shown.set(withTiming(1, FADE_IN));
  }, [shown]);
  const fade = useAnimatedStyle(() => ({ opacity: shown.get() }));
  return <Animated.View {...rest} style={[style, fade]} />;
}
