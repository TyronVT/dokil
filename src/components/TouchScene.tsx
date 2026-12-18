import { Canvas, Fill, Group, Path, Shader, Skia } from '@shopify/react-native-skia';
import * as Haptics from 'expo-haptics';
import { useEffect } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, FadeIn, ReduceMotion, type SharedValue, useAnimatedStyle, useDerivedValue,
  useReducedMotion, useSharedValue, withDelay, withRepeat, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import { playNote } from '../lib/sound';
import { FADE_IN, FADE_OUT, GLIDE, MEET, POINT } from '../theme/motion';
import { side, useTheme } from '../theme/tokens';
import { Txt } from './Txt';

export type TouchState = 'waiting' | 'met' | 'done' | 'failed';

// Drawn in a space 420 tall and scaled to the real height, so the glow is never cut off.
const TALL = 420;
const APART = 104;
// When the money has moved, the two sides stand this far from the middle, with the arrow between them.
const PARTED = 72;
/** One ring's life. Three are out at a time, so one leaves every 1.2 seconds. */
const BEAT_MS = 3600;
const REACH = 21;
const HEAD = 13;
const rgb = (hex: string) => Array.from(Skia.Color(hex)).slice(0, 3);
const YOU = rgb(side.you);
const THEM = rgb(side.them);
const MEETING = rgb(side.meet);

// Two circles joined by a smooth minimum, so they grow a neck like two drops.
// The colour always passes through `meet` halfway, because apricot straight to periwinkle turns grey.
const drops = Skia.RuntimeEffect.Make(`
const float RINGS = 130.0; // how far they travel
uniform float2 centre;
uniform float gap;
uniform float r;
uniform float px;
uniform float3 you;
uniform float3 them;
uniform float3 meet;
uniform float beat;
uniform float pulse;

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
  // Rings that leave the shape one after another and fade on the way out, like radar.
  float ring = 0.0;
  for (int i = 0; i < 3; i++) {
    float age = fract(beat + float(i) / 3.0);
    float left = 1.0 - age;
    float off = (d - RINGS * (1.0 - left * left)) / (1.2 + 2.0 * age);
    ring += left * left * exp(-off * off);
  }
  ring *= 0.6 * pulse * (1.0 - body);
  return half4(half3(colour * a + meet * ring * (1.0 - a)), half(a + ring * (1.0 - a)));
}`)!;

// Both point up, from you to them. The scene turns them over for money coming in.
const shaft = Skia.Path.Make().moveTo(0, REACH).lineTo(0, -REACH);
const head = Skia.Path.Make().moveTo(-HEAD, HEAD).lineTo(0, 0).lineTo(HEAD, HEAD);

// Drawn as text over the canvas, so names in any script get a font that has them.
function Initial({ name, up, gap, scale }: {
  name: string; up: 1 | -1; gap: SharedValue<number>; scale: number;
}) {
  const follow = useAnimatedStyle(() => ({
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
 * Apricot (`you`) below and periwinkle (`them`) above. They meet and rest as one. When the money has moved they part
 * again, and an arrow points to the side that got it: `flow` is `out` when you paid and `in` when you were paid.
 * With `pulse`, the one shape beats and sends out rings while the other person decides.
 * It also gives the sound and haptics of `done` and `failed`. The touch itself buzzes in useTouch.
 */
export function TouchScene({ state, flow, pulse = false, you, them, height = TALL }: {
  state: TouchState; flow: 'out' | 'in'; pulse?: boolean; you?: string; them?: string; height?: number;
}) {
  const t = useTheme();
  const still = useReducedMotion();
  const scale = height / TALL;
  const px = 1 / (scale * PixelRatio.get()); // read here, because the UI thread has no PixelRatio
  const width = useSharedValue(0);
  const breath = useSharedValue(0); // 0 to 1, how far they lean in while waiting
  const meet = useSharedValue(state === 'done' ? 1 : 0); // 0 apart, 1 one shape
  const part = useSharedValue(0); // 0 one shape, 1 two sides with room for the arrow
  const arrow = useSharedValue(0); // how much of it is drawn
  const beat = useSharedValue(0); // 0 to 1, over and over
  const rings = useSharedValue(0); // 0 none, 1 all there

  useEffect(() => {
    if (state === 'waiting' && !still) {
      const lean = { duration: 1200, easing: Easing.inOut(Easing.sin) };
      breath.set(withRepeat(withSequence(withTiming(1, lean), withTiming(0, lean)), -1));
    } else {
      cancelAnimation(breath);
    }
    const together = state === 'met' || state === 'done';
    meet.set(withSpring(together ? 1 : 0, together ? MEET : GLIDE));
    const done = state === 'done';
    part.set(done ? withDelay(still ? 0 : 40, withSpring(1, GLIDE)) : withSpring(0, GLIDE));
    arrow.set(done ? withDelay(still ? 0 : 300, withTiming(1, POINT)) : withTiming(0, FADE_OUT));

    if (done) {
      void playNote('paid');
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } else if (state === 'failed') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
  }, [state, still, breath, meet, part, arrow]);

  const calling = pulse && state === 'met';
  useEffect(() => {
    if (calling && !still) {
      beat.set(0);
      beat.set(withRepeat(withTiming(1, { duration: BEAT_MS, easing: Easing.linear }), -1));
    }
    // With animations off the rings stand still around it.
    rings.set(withTiming(calling ? 1 : 0, calling ? { ...FADE_IN, duration: 600 } : FADE_OUT, (finished) => {
      if (finished && !calling) cancelAnimation(beat);
    }));
  }, [calling, still, beat, rings]);

  const gap = useDerivedValue(() => Math.max(0, 1 - meet.get()) * (APART - breath.get() * 10) + part.get() * PARTED);
  const uniforms = useDerivedValue(() => ({
    centre: [0, 0],
    gap: gap.get(),
    // One shape rests at 64. Past 1 the spring swells it, which is the only overshoot in the app.
    r: 56 - 8 * Math.min(1, meet.get()) + 60 * Math.max(0, meet.get() - 1) - 12 * part.get()
      + 3 * rings.get() * (still ? 0 : 0.5 + 0.5 * Math.cos(6 * Math.PI * beat.get())), // swells as each ring leaves
    px,
    you: YOU,
    them: THEM,
    meet: MEETING,
    beat: beat.get(),
    pulse: rings.get(),
  }));
  const place = useDerivedValue(() => [
    { translateX: width.get() / 2 }, { translateY: height / 2 }, { scale },
  ]);
  const arrowOpacity = useDerivedValue(() => (arrow.get() > 0 ? 1 : 0)); // a round end would leave a dot
  const tip = useDerivedValue(() => [
    { translateY: REACH - 2 * REACH * arrow.get() }, { scale: Math.min(1, (2 * REACH * arrow.get()) / HEAD) },
  ]);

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
          <Group
            transform={[{ scaleY: flow === 'out' ? 1 : -1 }]} opacity={arrowOpacity}
            color={t.text} style="stroke" strokeWidth={5} strokeCap="round" strokeJoin="round"
          >
            <Path path={shaft} end={arrow} />
            <Group transform={tip}><Path path={head} /></Group>
          </Group>
        </Group>
      </Canvas>
      {you ? <Initial name={you} up={-1} gap={gap} scale={scale} /> : null}
      {them ? <Initial name={them} up={1} gap={gap} scale={scale} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  scene: { alignSelf: 'stretch' },
  centre: { alignItems: 'center', justifyContent: 'center' },
});
