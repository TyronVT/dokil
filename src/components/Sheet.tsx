import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { GLIDE, SNAP } from '../theme/motion';
import { radius, space, useTheme } from '../theme/tokens';
import { useBottom } from './useBottom';

const FLICK = 800; // dp per second

type Props = {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  /** When its window is up. A field cannot open the keyboard before that. */
  onShow?: () => void;
  /** No way to close it while money moves. */
  locked?: boolean;
};

export function Sheet({ open, onClose, children, onShow, locked = false }: Props) {
  const t = useTheme();
  const { top } = useSafeAreaInsets();
  const bottom = useBottom();
  const screen = useWindowDimensions().height;
  const [mounted, setMounted] = useState(open);
  const [tall, setTall] = useState(false);
  const room = useRef({ box: 0, content: 0 });

  // What was in the sheet stays in it while it slides away.
  const last = useRef(children);
  if (open) last.current = children;
  const wanted = useRef(open);
  wanted.current = open;

  const y = useSharedValue(screen); // 0 open, `height` closed
  const height = useSharedValue(0); // 0 until measured
  const scrolled = useSharedValue(0);
  const base = useSharedValue(0);

  const settled = () => {
    if (wanted.current) {
      // A flick got here before the owner answered. Come back only if it stays open.
      setTimeout(() => wanted.current && y.set(withSpring(0, GLIDE)), 100);
      return;
    }
    height.set(0);
    y.set(screen);
    scrolled.set(0);
    setMounted(false);
  };

  useEffect(() => {
    if (open) {
      setMounted(true);
      if (height.get() > 0) y.set(withSpring(0, GLIDE));
    } else if (height.get() > 0) {
      y.set(withSpring(height.get(), SNAP, (finished) => {
        'worklet';
        if (finished) scheduleOnRN(settled);
      }));
    } else {
      setMounted(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const measure = (h: number) => {
    const first = height.get() === 0;
    height.set(h);
    if (!first) return;
    y.set(h);
    y.set(withSpring(0, GLIDE));
  };

  const scroll = Gesture.Native();
  const pan = Gesture.Pan()
    .enabled(!locked)
    .activeOffsetY([-10, 10])
    .failOffsetX([-24, 24])
    .simultaneousWithExternalGesture(scroll)
    .onStart(() => {
      base.set(y.get());
    })
    .onUpdate((e) => {
      // Content scrolls first. The sheet moves from where the content reached its top.
      if (scrolled.get() > 0) {
        base.set(-e.translationY);
        return;
      }
      const next = base.get() + e.translationY;
      y.set(next > 0 ? next : tall ? 0 : next / (1 - next / 24)); // pulls up by 24 at most
    })
    .onEnd((e, success) => {
      const flicked = e.velocityY > FLICK && y.get() > 0;
      const far = y.get() > height.get() * 0.4 && e.velocityY > -FLICK;
      if (success && (flicked || far)) {
        scheduleOnRN(onClose);
        y.set(withSpring(height.get(), { ...SNAP, velocity: e.velocityY }, (finished) => {
          if (finished) scheduleOnRN(settled);
        }));
      } else {
        y.set(withSpring(0, { ...GLIDE, velocity: y.get() > 0 ? e.velocityY : 0 }));
      }
    });

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }));
  const scrimStyle = useAnimatedStyle(() => ({
    opacity: height.get() > 0 ? interpolate(y.get(), [0, height.get()], [1, 0], 'clamp') : 0,
  }));

  const close = () => {
    if (!locked) onClose();
  };
  const fitContent = () => {
    const overflows = room.current.content > room.current.box + 1;
    setTall(overflows);
    if (!overflows) scrolled.set(0);
  };

  return (
    <Modal visible={open || mounted} transparent statusBarTranslucent navigationBarTranslucent animationType="none" onShow={onShow} onRequestClose={close}>
      <GestureHandlerRootView style={{ flex: 1, justifyContent: 'flex-end', paddingTop: top + space.l }}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: t.scrim }, scrimStyle]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            accessibilityState={{ disabled: locked }}
            disabled={locked}
            onPress={close}
            style={{ flex: 1 }}
          />
        </Animated.View>
        <GestureDetector gesture={pan}>
          <Animated.View
            onLayout={(e) => measure(e.nativeEvent.layout.height)}
            style={[
              {
                flexShrink: 1, backgroundColor: t.raised,
                borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet,
              },
              sheetStyle,
            ]}>
            {/* Covers the gap when the sheet is pulled up past its end. */}
            <View style={{ position: 'absolute', top: '100%', left: 0, right: 0, height: space.xxl, backgroundColor: t.raised }} />
            <View style={{ alignSelf: 'center', width: 36, height: 4, borderRadius: 2, marginTop: space.s, backgroundColor: t.control, opacity: locked ? 0 : 1 }} />
            <GestureDetector gesture={scroll}>
            <ScrollView
              scrollEnabled={tall}
              overScrollMode="never"
              keyboardShouldPersistTaps="handled"
              scrollEventThrottle={16}
              onScroll={(e) => scrolled.set(e.nativeEvent.contentOffset.y)}
              onLayout={(e) => {
                room.current.box = e.nativeEvent.layout.height;
                fitContent();
              }}
              onContentSizeChange={(_, h) => {
                room.current.content = h;
                fitContent();
              }}
              style={{ flexGrow: 0, flexShrink: 1 }}
              contentContainerStyle={{ paddingHorizontal: space.screen, paddingTop: space.l, paddingBottom: space.l }}>
              {last.current}
            </ScrollView>
            </GestureDetector>
            <View style={{ height: bottom }} />
          </Animated.View>
        </GestureDetector>
      </GestureHandlerRootView>
    </Modal>
  );
}
