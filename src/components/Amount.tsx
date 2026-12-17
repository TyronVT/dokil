import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { splitMoney } from '../lib/money';
import { space, type } from '../theme/tokens';
import { Skeleton } from './Skeleton';
import { Txt } from './Txt';
import { useFit } from './useFit';

const COUNT_MS = 500;

/** Counts from what is on screen to the new value. Another change turns it round from there. */
function useCount(value: number | null, currency: string, animate: boolean) {
  const still = useReducedMotion();
  const [count, setCount] = useState({ shown: value, from: value, currency });
  const last = useRef(count);
  useEffect(() => {
    const put = (next: typeof count) => {
      last.current = next;
      setCount(next);
    };
    const from = last.current.currency === currency ? last.current.shown : null;
    if (!animate || still || value === null || from === null || from === value) {
      put({ shown: value, from: value, currency });
      return;
    }
    let frame = 0;
    let start: number | null = null;
    const step = (now: number) => {
      start ??= now;
      const p = Math.min(1, (now - start) / COUNT_MS);
      const shown = p < 1 ? from + (value - from) * (1 - (1 - p) ** 3) : value;
      put({ shown, from: p < 1 ? from : value, currency });
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, currency, animate, still]);
  const usable = animate && value !== null && count.shown !== null && count.currency === currency;
  return usable ? { shown: count.shown, from: count.from } : { shown: value, from: value };
}

type Props = { value: number | null; currency: string; sub?: string; animate?: boolean };

export function Amount({ value, currency, sub, animate = false }: Props) {
  const { shown, from } = useCount(value, currency, animate);
  const text = (n: number | null) => {
    const m = splitMoney(n ?? 0, currency);
    return m.sign + m.number;
  };
  // Sized for the wider end of the count, so the size holds still while it runs.
  const widest = text(from).length > text(value).length ? text(from) : text(value);
  const { size, onLayout } = useFit(widest);
  if (value === null || shown === null) {
    return (
      <View onLayout={onLayout} style={{ alignSelf: 'stretch', alignItems: 'center', gap: space.xs }}>
        <Skeleton width={200} height={type.amount.lineHeight} />
      </View>
    );
  }
  const parts = splitMoney(shown, currency);
  return (
    <View
      accessible
      accessibilityLabel={[text(value), sub].filter(Boolean).join(', ')}
      onLayout={onLayout}
      style={{ alignSelf: 'stretch', alignItems: 'center', gap: space.xs }}>
      <View style={{ minHeight: type.amount.lineHeight, justifyContent: 'center' }}>
        <Txt
          v="amount"
          tab
          numberOfLines={1}
          ellipsizeMode="clip"
          style={{ fontSize: size, lineHeight: Math.round(size * 1.125), letterSpacing: -size / 32 }}>
          <Txt v="amount" tone="text3" tab style={{ fontSize: size, lineHeight: Math.round(size * 1.125), letterSpacing: -size / 32 }}>{parts.sign}</Txt>
          {parts.number}
        </Txt>
      </View>
      {sub && <Txt tone="text3" tab style={{ textAlign: 'center' }}>{sub}</Txt>}
    </View>
  );
}
