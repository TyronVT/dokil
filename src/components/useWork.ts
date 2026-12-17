import { useRef, useState } from 'react';

/** Locks on the first tap until the promise that `onPress` returned is settled. */
export function useWork(onPress: () => unknown) {
  const running = useRef(false);
  const [working, setWorking] = useState(false);
  const run = async () => {
    if (running.current) return;
    const result = onPress();
    if (!(result instanceof Promise)) return;
    running.current = true;
    setWorking(true);
    try {
      await result;
    } finally {
      running.current = false;
      setWorking(false);
    }
  };
  return { working, run };
}
