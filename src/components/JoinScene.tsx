import { Canvas, Fill, Group, Path, Shader, Skia } from '@shopify/react-native-skia';
import * as Haptics from 'expo-haptics';
import { useEffect } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';
import {
  Easing, type SharedValue, useAnimatedReaction, useDerivedValue, useSharedValue, withDelay, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { playNote } from '../lib/sound';
import { DRAW, FADE_OUT, GLIDE, TENSION, WOBBLE } from '../theme/motion';
import { side } from '../theme/tokens';

const TALL = 420;
const APART = 104;
/** Where on the slide the two touch. Before it they drift together; at it they snap into one. */
export const CONTACT = 0.62;
/** Half the distance between centres at contact. The circles overlap a little, so the neck is already there. */
const TOUCHING = 50;
/** After the slide lands, a beat before the check, like the last shot of a trailer. */
export const BEAT = 420;
// Slow at first, still speeding up at contact, so the snap continues the motion instead of starting it.
const approach = Easing.bezierFn(0.45, 0, 0.8, 0.45);
const rgb = (hex: string) => Array.from(Skia.Color(hex)).slice(0, 3);
const YOU = rgb(side.you);
const THEM = rgb(side.them);
const MEETING = rgb(side.meet);

// Two drops joined by a smooth minimum. `k` is how far the surface reaches across the gap,
// `stretch` pulls each drop long toward the other, and `squash` is the wobble after they join.
const drops = Skia.RuntimeEffect.Make(`
uniform float gap;
uniform float r;
uniform float k;
uniform float stretch;
uniform float2 squash;
uniform float px;
uniform float3 you;
uniform float3 them;
uniform float3 meet;

float drop(float2 q, float s) {
  float2 e = float2(r, r * s);
  return (length(q / e) - 1.0) * min(e.x, e.y);
}

half4 main(float2 p) {
  p = p / squash;
  float above = drop(p + float2(0, gap), stretch);
  float below = drop(p - float2(0, gap), stretch);
  float h = clamp(0.5 + (below - above) / (2.0 * k), 0.0, 1.0);
  float d = mix(below, above, h) - k * h * (1.0 - h);
  float t = smoothstep(-96.0, 96.0, below - above);
  float3 colour = t < 0.5 ? mix(you, meet, t * 2.0) : mix(meet, them, t * 2.0 - 1.0);
  float body = clamp(0.5 - d / px, 0.0, 1.0);
  float glow = 0.2 * exp(-d * d / 900.0);
  float alpha = max(body, glow);
  return half4(half3(colour * alpha), half(alpha));
}`)!;

const tick = Skia.Path.Make().moveTo(-21, 1).lineTo(-7, 15).lineTo(21, -14);
const buzz = () => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); };
const confirm = () => {
  void playNote('confirm');
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
};

/**
 * The welcome scene, driven by the slide's `progress` (0 to 1). Apricot (you) below, periwinkle (them) above.
 * They drift together along a curve, snap into one at CONTACT, and with `done` the check draws after a beat.
 */
export function JoinScene({ progress, done, height = 320 }: {
  progress: SharedValue<number>; done: boolean; height?: number;
}) {
  const scale = height / TALL;
  const px = 1 / (scale * PixelRatio.get()); // read here, because the UI thread has no PixelRatio
  const width = useSharedValue(0);
  const merge = useSharedValue(0); // 0 apart, 1 one drop
  const wobble = useSharedValue(0); // below 0 the drop is tall, above 0 wide
  const check = useSharedValue(0);

  // Crossing contact snaps them together on their own, like surface tension. Going back a little past it pulls them apart.
  useAnimatedReaction(() => progress.get(), (p, before) => {
    if (before === null) return;
    if (p >= CONTACT && before < CONTACT && merge.get() < 0.5) {
      merge.set(withSpring(1, TENSION));
      // Two drops join long along the line between them, then ring: wide, tall, wide, smaller each time.
      wobble.set(withSequence(withTiming(-1, { duration: 0 }), withSpring(0, WOBBLE)));
      scheduleOnRN(buzz);
    } else if (p < CONTACT - 0.04 && merge.get() >= 0.5) {
      merge.set(withSpring(0, GLIDE));
    }
  });

  useEffect(() => {
    check.set(done ? withDelay(BEAT, withTiming(1, DRAW)) : withTiming(0, FADE_OUT));
  }, [done, check]);
  // Sound and haptic land on the frame the check starts drawing, not when it ends.
  useAnimatedReaction(() => check.get() > 0, (now, before) => {
    if (now && before === false && done) scheduleOnRN(confirm);
  }, [done]);

  const uniforms = useDerivedValue(() => {
    const near = approach(Math.min(1, Math.max(0, progress.get() / CONTACT)));
    const m = merge.get();
    const together = Math.min(1, m);
    const sx = 1 + 0.22 * wobble.get() * together;
    return {
      gap: Math.max(0, (APART - (APART - TOUCHING) * near) * (1 - m)),
      r: 56 - 8 * together,
      k: 32 + 56 * near * near + 24 * together,
      stretch: 1 + 0.16 * near * near * (1 - together),
      squash: [sx, 1 / sx],
      px, you: YOU, them: THEM, meet: MEETING,
    };
  });
  const place = useDerivedValue(() => [{ translateX: width.get() / 2 }, { translateY: height / 2 }, { scale }]);
  const tickOpacity = useDerivedValue(() => (check.get() > 0 ? 1 : 0));

  return (
    <View
      style={[styles.scene, { height }]}
      onLayout={(e) => { width.set(e.nativeEvent.layout.width); }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Canvas style={StyleSheet.absoluteFill}>
        <Group transform={place}>
          <Fill><Shader source={drops} uniforms={uniforms} /></Fill>
          <Path
            path={tick} style="stroke" strokeWidth={5} strokeCap="round" strokeJoin="round"
            color={side.onSide} start={0} end={check} opacity={tickOpacity}
          />
        </Group>
      </Canvas>
    </View>
  );
}

const styles = StyleSheet.create({ scene: { alignSelf: 'stretch' } });
