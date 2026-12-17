import { LoaderCircle, type LucideIcon } from 'lucide-react-native';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { FADE_IN, FADE_OUT } from '../theme/motion';

/** The icon and its spinner share one box, so the width never changes. */
export function BusyIcon({ icon: Icon, busy, size, color }: { icon: LucideIcon; busy: boolean; size: number; color: string }) {
  const still = useReducedMotion();
  const work = useSharedValue(busy ? 1 : 0);
  useEffect(() => {
    work.set(withTiming(busy ? 1 : 0, busy ? FADE_IN : FADE_OUT));
  }, [busy, work]);
  const iconStyle = useAnimatedStyle(() => ({ opacity: 1 - work.get() }));
  const spinStyle = useAnimatedStyle(() => ({ opacity: work.get() }));
  return (
    <View style={{ width: size, height: size }} importantForAccessibility="no-hide-descendants">
      <Animated.View style={iconStyle}>
        <Icon size={size} color={color} strokeWidth={1.5} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, spinStyle]}>
        {still
          ? <LoaderCircle size={size} color={color} strokeWidth={1.5} />
          : <ActivityIndicator size={size} color={color} animating={busy} />}
      </Animated.View>
    </View>
  );
}
