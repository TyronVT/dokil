import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { ensureSession, supabase } from '../lib/supabase';

const POLL_MS = 2000;
/** For react-query. A poll must not cancel a slow read that is still on its way, a change has to. */
type Read = (options: { cancelRefetch: boolean }) => void;
let count = 0;

/**
 * Calls `read` when one of this person's rows changes, and every 2 seconds while the live connection is down.
 * `filter` looks like `id=eq.1`. null means there is nothing to listen to yet, undefined means every row they can see.
 */
export function useLive(table: 'deals' | 'payments' | 'touch_sessions', filter: string | null | undefined, read: Read) {
  const cb = useRef(read);
  cb.current = read;

  useEffect(() => {
    if (filter === null) return;
    let on = true;
    let poll: ReturnType<typeof setInterval> | undefined;
    const setLive = (live: boolean) => {
      if (!on) return;
      clearInterval(poll);
      if (live) cb.current({ cancelRefetch: true }); // whatever changed while nobody was listening
      else poll = setInterval(() => { if (AppState.currentState === 'active') cb.current({ cancelRefetch: false }); }, POLL_MS);
    };
    setLive(false);

    const channel = supabase
      .channel(`${table}-${++count}`, { config: { postgres_changes_options: { wait: true } } })
      .on('postgres_changes', { event: '*', schema: 'public', table, filter }, () => cb.current({ cancelRefetch: true }));
    // The rows are private, so the socket needs the person's token before it joins.
    let retry: ReturnType<typeof setTimeout> | undefined;
    const join = async () => {
      try {
        await ensureSession();
        await supabase.realtime.setAuth();
        if (on) channel.subscribe((status) => setLive(status === 'SUBSCRIBED'));
      } catch {
        if (on) retry = setTimeout(join, 5000);
      }
    };
    void join();
    const app = AppState.addEventListener('change', (s) => { if (s === 'active') cb.current({ cancelRefetch: true }); });

    return () => {
      on = false;
      clearInterval(poll);
      clearTimeout(retry);
      app.remove();
      void supabase.removeChannel(channel);
    };
  }, [table, filter]);
}
