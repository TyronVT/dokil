import * as Haptics from 'expo-haptics';
import type { LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { type SharedValue, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { SNAP } from '../theme/motion';
import { hit, radius, space, useTheme } from '../theme/tokens';
import { Txt } from './Txt';

const PAD = 4;
const KNOB = hit.primary - PAD * 2;
/** Lands on the end without passing it, carrying the flick's speed. */
const LAND = { duration: 300, dampingRatio: 1, overshootClamping: true, reduceMotion: SNAP.reduceMotion };

/**
 * The screen's main action as a slide: drag the knob to the end, or flick it. `progress` runs 0 to 1 with the knob,
 * so a scene can follow the finger. Screen readers get a plain button, because a slide cannot be done with them.
 */
export function SwipeButton({ label, icon: Icon, progress, onSwipe, done = false }: {
  label: string; icon: LucideIcon; progress: SharedValue<number>; onSwipe: () => void; done?: boolean;
}) {
  const t = useTheme();
  const end = useSharedValue(1); // how far the knob can travel, in points
  const from = useSharedValue(0);

  const commit = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onSwipe();
  };

  const slide = Gesture.Pan()
    .enabled(!done)
    .activeOffsetX([-8, 8])
    .onBegin(() => { from.set(progress.get() * end.get()); })
    .onUpdate((e) => {
      const max = end.get();
      const raw = from.get() + e.translationX;
      // Past either end it resists, like pulling on rubber.
      const x = raw < 0 ? -Math.sqrt(-raw) * 2 : raw > max ? max + Math.sqrt(raw - max) * 2 : raw;
      progress.set(x / max);
    })
    .onEnd((e) => {
      const velocity = e.velocityX / end.get();
      if (progress.get() > 0.6 || (velocity > 2 && progress.get() > 0.2)) {
        progress.set(withSpring(1, { ...LAND, velocity }));
        scheduleOnRN(commit);
      } else {
        progress.set(withSpring(0, { ...SNAP, velocity }));
      }
    });

  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: progress.get() * end.get() }] }));
  const fade = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - progress.get() / 0.6) }));

  return (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: done }}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={() => {
        if (done) return;
        progress.set(withSpring(1, LAND));
        commit();
      }}
      onLayout={(e) => { end.set(Math.max(1, e.nativeEvent.layout.width - KNOB - PAD * 2)); }}
      style={[styles.track, { backgroundColor: t.surface, borderColor: t.line }]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, styles.centre, fade]}>
        <Txt v="button" style={{ paddingLeft: KNOB }}>{label}</Txt>
      </Animated.View>
      <GestureDetector gesture={slide}>
        <Animated.View hitSlop={PAD} style={[styles.knob, { backgroundColor: t.ink }, knob]}>
          <Icon size={20} color={t.onInk} strokeWidth={1.5} />
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: hit.primary, borderRadius: radius.control, borderWidth: 1, padding: PAD - 1, justifyContent: 'center' },
  centre: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.l },
  knob: { width: KNOB, height: KNOB, borderRadius: radius.control - PAD, alignItems: 'center', justifyContent: 'center' },
});
