import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import DokilNfc, { type NfcStatus } from '../../../modules/dokil-nfc';

/** Read again when the app returns from the settings, or when the quick settings panel closes over it. */
export function useNfcStatus(): NfcStatus {
  const [status, setStatus] = useState(() => DokilNfc.status());
  useEffect(() => {
    const read = () => setStatus(DokilNfc.status());
    const subs = [AppState.addEventListener('change', read)];
    // `focus` exists only on Android, where the quick settings panel can cover the app without leaving it.
    if (Platform.OS === 'android') subs.push(AppState.addEventListener('focus', read));
    return () => subs.forEach((s) => s.remove());
  }, []);
  // Android needs a moment to switch it on, often after the settings have closed.
  useEffect(() => {
    if (status !== 'off') return;
    const timer = setInterval(() => setStatus(DokilNfc.status()), 1000);
    return () => clearInterval(timer);
  }, [status]);
  return status;
}
