import { Canvas, Fill, Group, Path, Shader, Skia } from '@shopify/react-native-skia';
import * as Haptics from 'expo-haptics';
import { useEffect } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, FadeIn, ReduceMotion, type SharedValue, useAnimatedStyle, useDerivedValue,
  useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { playNote } from '../lib/sound';
import { DRAW, FADE_OUT, GLIDE, MEET } from '../theme/motion';
import { side } from '../theme/tokens';
import { Txt } from './Txt';

export type TouchState = 'waiting' | 'met' | 'done' | 'failed';

// Drawn in a space 420 tall and scaled to the real height, so the glow is never cut off.
const TALL = 420;
const APART = 104;
const rgb = (hex: string) => Array.from(Skia.Color(hex)).slice(0, 3);
const YOU = rgb(side.you);
const THEM = rgb(side.them);
const MEETING = rgb(side.meet);

// Two circles joined by a smooth minimum, so they grow a neck like two drops.
// The colour always passes through `meet` halfway, because apricot straight to periwinkle turns grey.
const drops = Skia.RuntimeEffect.Make(`
uniform float2 centre;
uniform float gap;
uniform float r;
uniform float px;
uniform float3 you;
uniform float3 them;
uniform float3 meet;

half4 main(float2 p) {
  float above = length(p - centre + float2(0, gap)) - r;
  float below = length(p - centre - float2(0, gap)) - r;
  float h = clamp(0.5 + (below - above) / 128.0, 0.0, 1.0);
  float d = mix(below, above, h) - 64.0 * h * (1.0 - h);
  float t = smoothstep(-96.0, 96.0, below - above);
  float3 colour = t < 0.5 ? mix(you, meet, t * 2.0) : mix(meet, them, t * 2.0 - 1.0);
  float body = clamp(0.5 - d / px, 0.0, 1.0);
  float glow = 0.2 * exp(-d * d / 900.0);
  float a = max(body, glow);
  return half4(half3(colour * a), half(a));
}`)!;

const tick = Skia.PathBuilder.Make().moveTo(-21, 1).lineTo(-7, 15).lineTo(21, -14).build();

// Drawn as text over the canvas, so names in any script get a font that has them.
function Initial({ name, up, gap, check, scale }: {
  name: string; up: 1 | -1; gap: SharedValue<number>; check: SharedValue<number>; scale: number;
}) {
  const follow = useAnimatedStyle(() => ({
    opacity: Math.max(0, 1 - check.get() * 4),
    transform: [{ translateY: -up * Math.max(22, gap.get()) * scale }, { scale }],
  }));
  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.centre, follow]}>
      <Animated.View entering={up === 1 ? FadeIn.duration(180).reduceMotion(ReduceMotion.System) : undefined}>
        <Txt v="title" tone="onSide" allowFontScaling={false}>{[...name.trim()][0]?.toUpperCase()}</Txt>
      </Animated.View>
    </Animated.View>
  );
}

/**
 * Apricot (`you`) below and periwinkle (`them`) above. They meet, rest as one, and get a check mark.
 * It also gives the sound and haptics of `done` and `failed`. The touch itself buzzes in useTouch.
 */
export function TouchScene({ state, you, them, height = TALL }: {
  state: TouchState; you?: string; them?: string; height?: number;
}) {
  const still = useReducedMotion();
  const scale = height / TALL;
  const px = 1 / (scale * PixelRatio.get()); // read here, because the UI thread has no PixelRatio
  const width = useSharedValue(0);
  const breath = useSharedValue(0); // 0 to 1, how far they lean in while waiting
  const meet = useSharedValue(state === 'done' ? 1 : 0); // 0 apart, 1 one shape
  const check = useSharedValue(0);

  useEffect(() => {
    if (state === 'waiting' && !still) {
      const lean = { duration: 1200, easing: Easing.inOut(Easing.sin) };
      breath.set(withRepeat(withSequence(withTiming(1, lean), withTiming(0, lean)), -1));
    } else {
      cancelAnimation(breath);
    }
    const together = state === 'met' || state === 'done';
    meet.set(withSpring(together ? 1 : 0, together ? MEET : GLIDE));
    check.set(state === 'done' ? withDelay(still ? 0 : 160, withTiming(1, DRAW)) : withTiming(0, FADE_OUT));

    if (state === 'done') {
      void playNote('paid');
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } else if (state === 'failed') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
  }, [state, still, breath, meet, check]);

  const gap = useDerivedValue(() => Math.max(0, 1 - meet.get()) * (APART - breath.get() * 10));
  const uniforms = useDerivedValue(() => ({
    centre: [0, 0],
    gap: gap.get(),
    // One shape rests at 64. Past 1 the spring swells it, which is the only overshoot in the app.
    r: 56 - 8 * Math.min(1, meet.get()) + 60 * Math.max(0, meet.get() - 1),
    px,
    you: YOU,
    them: THEM,
    meet: MEETING,
  }));
  const place = useDerivedValue(() => [
    { translateX: width.get() / 2 }, { translateY: height / 2 }, { scale },
  ]);
  const checkOpacity = useDerivedValue(() => (check.get() > 0 ? 1 : 0));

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
            color={side.onSide} start={0} end={check} opacity={checkOpacity}
          />
        </Group>
      </Canvas>
      {you ? <Initial name={you} up={-1} gap={gap} check={check} scale={scale} /> : null}
      {them ? <Initial name={them} up={1} gap={gap} check={check} scale={scale} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  scene: { alignSelf: 'stretch' },
  centre: { alignItems: 'center', justifyContent: 'center' },
});
