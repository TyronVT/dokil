import { router, useFocusEffect } from 'expo-router';
import { ArrowRight } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useReducedMotion, useSharedValue } from 'react-native-reanimated';
import { Screen, Txt } from '../components';
import { BEAT, JoinScene } from '../components/JoinScene';
import { SwipeButton } from '../components/SwipeButton';
import { DRAW } from '../theme/motion';
import { space } from '../theme/tokens';

export default function Welcome() {
  const still = useReducedMotion();
  const progress = useSharedValue(0);
  const [done, setDone] = useState(false);

  // Coming back from the next screen starts over.
  useFocusEffect(useCallback(() => {
    setDone(false);
    progress.set(0);
  }, [progress]));

  const start = () => {
    setDone(true);
    // The slide lands, a beat, the check, then a moment to see it.
    setTimeout(() => router.push('/name'), still ? 700 : BEAT + DRAW.duration + 700);
  };

  return (
    <Screen footer={<SwipeButton label="Get started" icon={ArrowRight} progress={progress} onSwipe={start} done={done} />}>
      <View style={{ flex: 1, justifyContent: 'center', paddingVertical: space.xl }}>
        <JoinScene progress={progress} done={done} height={320} />
      </View>
      <View style={{ gap: space.m, paddingBottom: space.l }}>
        <Txt v="title" accessibilityRole="header">Pay by holding phones together.</Txt>
        <Txt tone="text2">Send money in person, or lock it until you meet.</Txt>
      </View>
    </Screen>
  );
}
