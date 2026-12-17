import { router } from 'expo-router';
import { ArrowRight } from 'lucide-react-native';
import { View } from 'react-native';
import { Button, Screen, TouchScene, Txt } from '../components';
import { space } from '../theme/tokens';

export default function Welcome() {
  return (
    <Screen footer={<Button label="Get started" icon={ArrowRight} onPress={() => router.push('/name')} />}>
      <View style={{ flex: 1, justifyContent: 'center', paddingVertical: space.xl }}>
        <TouchScene state="waiting" height={320} />
      </View>
      <View style={{ gap: space.m, paddingBottom: space.l }}>
        <Txt v="title" accessibilityRole="header">Pay by holding phones together.</Txt>
        <Txt tone="text2">Send money in person, or lock it until you meet.</Txt>
      </View>
    </Screen>
  );
}
