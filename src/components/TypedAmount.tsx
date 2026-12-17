import { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
  FadeInDown, FadeOut, LayoutAnimationConfig, LinearTransition, useAnimatedStyle, useSharedValue, withSpring,
} from 'react-native-reanimated';
import { sign } from '../lib/money';
import { FADE_IN, FADE_OUT, SNAP } from '../theme/motion';
import { type } from '../theme/tokens';
import { groupDigits } from './amountText';
import { Txt } from './Txt';
import { useFit } from './useFit';

const enter = FadeInDown.duration(FADE_IN.duration).easing(FADE_IN.easing).reduceMotion(FADE_IN.reduceMotion)
  .withInitialValues({ opacity: 0, transform: [{ translateY: 6 }] });
const exit = FadeOut.duration(FADE_OUT.duration).easing(FADE_OUT.easing).reduceMotion(FADE_OUT.reduceMotion);
const slide = LinearTransition.springify(SNAP.duration).dampingRatio(SNAP.dampingRatio).reduceMotion(SNAP.reduceMotion);

/** Digits keep their key while typing. Commas count from the point, so they slide instead of being replaced. */
function keyed(text: string) {
  const wholeEnd = text.includes('.') ? text.indexOf('.') : text.length;
  let digit = 0;
  return Array.from(text, (char, i) => ({ char, key: char === ',' ? `c${wholeEnd - i}` : char === '.' ? 'point' : `d${digit++}` }));
}

export function TypedAmount({ value, currency }: { value: string; currency: string }) {
  const text = groupDigits(value);
  const { size, onLayout } = useFit(sign(currency) + text);
  // The digits are drawn at full size and scaled together, so shrinking glides too.
  const scale = useSharedValue(size / type.amount.fontSize);
  useEffect(() => {
    scale.set(withSpring(size / type.amount.fontSize, SNAP));
  }, [size, scale]);
  const fit = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <View
      accessible
      accessibilityLiveRegion="polite"
      accessibilityLabel={sign(currency) + text}
      onLayout={onLayout}
      style={{ alignItems: 'center' }}>
      <LayoutAnimationConfig skipEntering>
        <Animated.View style={[{ flexDirection: 'row', justifyContent: 'center' }, fit]}>
          <Animated.View layout={slide}>
            <Txt v="amount" tone="text3">{sign(currency)}</Txt>
          </Animated.View>
          {keyed(text).map(({ char, key }) => (
            <Animated.View key={value ? key : 'empty'} layout={slide} entering={enter} exiting={exit}>
              <Txt v="amount" tone={value ? 'text' : 'text3'} tab>{char}</Txt>
            </Animated.View>
          ))}
        </Animated.View>
      </LayoutAnimationConfig>
    </View>
  );
}
