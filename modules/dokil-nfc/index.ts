import { NativeModule, requireOptionalNativeModule } from 'expo';

export type NfcStatus = 'ready' | 'off' | 'unsupported';
export type TouchProof = { sessionId: string; challenge: string; mac: string };

type Events = {
  onTouched: (e: { sessionId: string }) => void;
  onTouchRead: (e: TouchProof) => void;
  onTouchError: (e: { code: 'NOT_READY' | 'LOST' }) => void;
};

declare class DokilNfcModule extends NativeModule<Events> {
  status(): NfcStatus;
  arm(sessionHex: string, keyHex: string): Promise<void>;
  startReading(): Promise<void>;
  stop(): Promise<void>;
  openNfcSettings(): void;
}
// iPhone has no module: it reports no NFC, and the app offers codes and QR instead.
const noNfc = {
  status: () => 'unsupported',
  arm: async () => {},
  startReading: async () => {},
  stop: async () => {},
  openNfcSettings: () => {},
  addListener: () => ({ remove: () => {} }),
} as unknown as DokilNfcModule;

export default requireOptionalNativeModule<DokilNfcModule>('DokilNfc') ?? noNfc;
