import { Smartphone } from 'lucide-react-native';
import { View } from 'react-native';
import { Screen, Txt } from '../../../components';
import { space, useTheme } from '../../../theme/tokens';

/** A deal has no code to fall back on, because a photo of one could release the money from anywhere. */
export function NeedsNfc({ title, next }: { title: string; next: string }) {
  const t = useTheme();
  return (
    <Screen title={title} back>
      <View style={{ gap: space.m, paddingTop: space.xl }}>
        <Smartphone size={32} color={t.text2} strokeWidth={1.5} />
        <Txt v="heading">This needs a phone with NFC</Txt>
        <Txt tone="text2">This phone doesn't have it. A deal is paid only when two phones touch, so a code can't be used here.</Txt>
        <Txt tone="text2">{next}</Txt>
      </View>
    </Screen>
  );
}
