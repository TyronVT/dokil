import { useEffect, useState } from 'react';
import { Keyboard } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Space covered at the bottom: the navigation bar, plus the keyboard when it is open. */
export function useBottom() {
  const insets = useSafeAreaInsets();
  const [keyboard, setKeyboard] = useState(() => Keyboard.metrics()?.height ?? 0);
  useEffect(() => {
    // Android reports the height without the navigation bar, so the two add up.
    const show = Keyboard.addListener('keyboardDidShow', (e) => setKeyboard(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return insets.bottom + keyboard;
}
