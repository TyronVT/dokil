import { useEffect, useState } from 'react';

/** The time, read again every 5 seconds, for texts and buttons that depend on it. */
export function useNow() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
