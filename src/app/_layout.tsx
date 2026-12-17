import '../lib/polyfills';
import { PlusJakartaSans_400Regular } from '@expo-google-fonts/plus-jakarta-sans/400Regular';
import { PlusJakartaSans_500Medium } from '@expo-google-fonts/plus-jakarta-sans/500Medium';
import { PlusJakartaSans_600SemiBold } from '@expo-google-fonts/plus-jakarta-sans/600SemiBold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { useLinkingURL } from 'expo-linking';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useRef } from 'react';
import { useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useStage } from '../features/wallet/useStage';
import { queryClient } from '../lib/query';
import { useTheme } from '../theme/tokens';

void SplashScreen.preventAutoHideAsync();

/** A deal opened from a link has Home behind it. */
export const unstable_settings = { anchor: 'index' };

const dealCode = (url: string | null) => /^dokil:\/\/deal\/([a-z0-9]{6})$/i.exec(url ?? '')?.[1];

export default function Layout() {
  const t = useTheme();
  const light = useColorScheme() === 'light';
  const stage = useStage();
  const url = useLinkingURL();
  const waitingCode = useRef<string>(undefined);
  const [loaded, fontError] = useFonts({
    PlusJakartaSans_400Regular, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold,
  });
  const drawn = (loaded || !!fontError) && stage !== 'loading';

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(t.bg);
  }, [t.bg]);

  useEffect(() => {
    if (drawn) SplashScreen.hide();
  }, [drawn]);

  // The router opens links by itself once a wallet exists. Before that, the deal waits for setup to finish.
  useEffect(() => {
    if (stage === 'loading') return;
    if (stage !== 'ready') {
      waitingCode.current = dealCode(url);
      return;
    }
    const code = waitingCode.current;
    waitingCode.current = undefined;
    if (code) router.push({ pathname: '/deal/[code]', params: { code } });
  }, [stage, url]);

  if (!drawn) return null;
  const ready = stage === 'ready';
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: t.bg }}>
      <QueryClientProvider client={queryClient}>
        <StatusBar style={light ? 'dark' : 'light'} />
        {/* The first screen whose guard passes is where the app opens, so the order matters. */}
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.bg } }}>
          <Stack.Protected guard={ready}>
            <Stack.Screen name="index" />
            <Stack.Screen name="activity" />
            <Stack.Screen name="settings" />
            <Stack.Screen name="receive" />
            <Stack.Screen name="send/amount" />
            <Stack.Screen name="send/touch" />
            <Stack.Screen name="deal/new" />
            <Stack.Screen name="deal/[code]" />
            <Stack.Screen name="deal/lock" />
            <Stack.Screen name="deal/hand-over" />
            <Stack.Screen name="deal/collect" />
          </Stack.Protected>
          <Stack.Protected guard={stage === 'welcome'}>
            <Stack.Screen name="welcome" />
          </Stack.Protected>
          <Stack.Protected guard={!ready}>
            <Stack.Screen name="protect" />
            <Stack.Screen name="name" />
          </Stack.Protected>
        </Stack>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
