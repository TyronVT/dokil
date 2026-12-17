import { CameraView, useCameraPermissions } from 'expo-camera';
import { useFocusEffect } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Camera, Settings } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { AppState, Linking, StyleSheet, View } from 'react-native';
import { Button, Txt } from '../../../components';
import { radius, space } from '../../../theme/tokens';

const PAY_CODE = /^dokil:\/\/pay\/([0-9a-f]{32})\/([^/?#]+)$/i;

/** Reads the payment code from the other phone, once. Asks for the camera only here. */
export function CodeScanner({ onCode }: { onCode: (c: { sessionId: string; code: string }) => void }) {
  const [permission, ask, read] = useCameraPermissions();
  const [focused, setFocused] = useState(false);
  const [wrong, setWrong] = useState(false);
  const [found, setFound] = useState(false);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void read(); });
      return () => {
        setFocused(false);
        sub.remove();
      };
    }, [read]),
  );

  if (!permission) return null;
  if (!permission.granted) {
    return (
      <View style={styles.ask}>
        <Txt v="heading" style={styles.center}>Scan the code on their phone</Txt>
        <Txt tone="text2" style={styles.center}>
          {permission.canAskAgain
            ? 'Dokil needs the camera for this. It only looks for the code and saves no pictures.'
            : 'The camera is turned off for Dokil. Allow it in the settings, then come back here.'}
        </Txt>
        <View style={styles.action}>
          {permission.canAskAgain
            ? <Button label="Allow the camera" icon={Camera} onPress={ask} />
            : <Button label="Open settings" icon={Settings} onPress={() => Linking.openSettings()} />}
        </View>
      </View>
    );
  }
  return (
    <View style={styles.scan}>
      <View style={styles.frame} accessible accessibilityRole="image" accessibilityLabel="Camera, looking for a code">
        {focused && !found ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={({ data }) => {
              const match = PAY_CODE.exec(data);
              if (!match) return setWrong(true);
              setFound(true);
              void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              onCode({ sessionId: match[1].toLowerCase(), code: match[2] });
            }}
          />
        ) : null}
      </View>
      <View accessibilityLiveRegion="polite">
        <Txt v="heading" style={styles.center}>
          {wrong ? 'That is not a payment code. Ask them to open Receive' : 'Point at the code on their phone'}
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  ask: { paddingTop: space.xxl, gap: space.m, alignSelf: 'stretch' },
  action: { marginTop: space.m },
  scan: { gap: space.xl, paddingTop: space.l, alignSelf: 'stretch' },
  frame: { aspectRatio: 1, borderRadius: radius.card, overflow: 'hidden', backgroundColor: '#000' },
  center: { textAlign: 'center' },
});
