import { useEffect, useState } from 'react';
import { View, type DimensionValue } from 'react-native';
import { radius as corner, useTheme } from '../theme/tokens';

type Props = { width: DimensionValue; height: number; radius?: number };

/** Keeps its space from the start, shows nothing for 300 ms, then a still shape. */
export function Skeleton({ width, height, radius = corner.control }: Props) {
  const t = useTheme();
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 300);
    return () => clearTimeout(timer);
  }, []);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      style={{ width, height, maxWidth: '100%', borderRadius: radius, backgroundColor: late ? t.line : 'transparent' }}
    />
  );
}
