import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { SNAP } from '../theme/motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type Props = Omit<PressableProps, 'style' | 'onPressIn' | 'onPressOut' | 'disabled'> & {
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
  /** Not pressable, but still drawn at full strength. */
  busy?: boolean;
};

/** The one press feedback: 97% and 85% in 80 ms, then back with SNAP. */
export function Press({ style, disabled = false, busy = false, ...rest }: Props) {
  const down = useSharedValue(0);
  const feedback = useAnimatedStyle(() => ({
    opacity: (disabled ? 0.4 : 1) * (1 - 0.15 * down.get()),
    transform: [{ scale: 1 - 0.03 * down.get() }],
  }), [disabled]);
  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy, busy }}
      pressRetentionOffset={16}
      {...rest}
      disabled={disabled || busy}
      onPressIn={() => down.set(withTiming(1, { duration: 80, reduceMotion: ReduceMotion.System }))}
      onPressOut={() => down.set(withSpring(0, SNAP))}
      style={[style, feedback]}
    />
  );
}
