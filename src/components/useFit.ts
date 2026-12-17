import { useState } from 'react';
import { useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { space } from '../theme/tokens';
import { fitSize } from './amountText';

/** Starts from the screen width, so the first frame is already right in the usual place. */
export function useFit(text: string) {
  const { width: screen, fontScale } = useWindowDimensions();
  const [measured, setMeasured] = useState<number | null>(null);
  return {
    size: fitSize(text, measured ?? screen - 2 * space.screen, fontScale),
    onLayout: (e: LayoutChangeEvent) => setMeasured(e.nativeEvent.layout.width),
  };
}
