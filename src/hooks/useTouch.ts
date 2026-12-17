import DokilNfc, { type TouchProof } from '../../modules/dokil-nfc';
import { useFocusEffect } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useCallback, useRef } from 'react';

/** Stops the radio when the screen loses focus. It stays on until then, see below. */
function useStopOnBlur(used: boolean) {
  useFocusEffect(
    useCallback(() => {
      if (!used) return;
      return () => { void DokilNfc.stop(); };
    }, [used]),
  );
}

/**
 * Sending side. Listens while focused and `active`, and ignores everything after the first good touch. Toggle `active`
 * to try again. The reader itself stays on: the phones are still together then, and without it Android would treat the
 * other phone as an unknown tag and show its own message over the app.
 */
export function useTouchReader(active: boolean, onProof: (p: TouchProof) => void, onMiss: (code: 'LOST' | 'NOT_READY') => void) {
  const cb = useRef({ onProof, onMiss });
  cb.current = { onProof, onMiss };

  useStopOnBlur(true);
  useFocusEffect(
    useCallback(() => {
      if (!active) return;
      let got = false;
      const read = DokilNfc.addListener('onTouchRead', (proof) => {
        if (got) return;
        got = true;
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        cb.current.onProof(proof);
      });
      const miss = DokilNfc.addListener('onTouchError', (e) => { if (!got) cb.current.onMiss(e.code); });
      void DokilNfc.startReading();
      return () => {
        read.remove();
        miss.remove();
      };
    }, [active]),
  );
}

/** Receiving side. Answers touches while focused, and may call `onTouched` again if a touch is repeated. Pass a fresh session when the old one is done or about to expire: it replaces the old one without switching the radio off. */
export function useTouchReceiver(session: { id: string; key: string } | null, onTouched: () => void) {
  const cb = useRef(onTouched);
  cb.current = onTouched;

  useStopOnBlur(!!session);
  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      const sub = DokilNfc.addListener('onTouched', (e) => {
        if (e.sessionId !== session.id) return;
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        cb.current();
      });
      void DokilNfc.arm(session.id, session.key);
      return () => sub.remove();
    }, [session]),
  );
}
