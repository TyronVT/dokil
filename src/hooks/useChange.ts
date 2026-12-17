import { useEffect, useRef } from 'react';

/** Runs `then` when `value` changes, but not for the first value that is known. */
export function useChange(value: string | undefined, then: () => void) {
  const last = useRef(value);
  useEffect(() => {
    if (last.current !== undefined && value !== undefined && last.current !== value) then();
    last.current = value ?? last.current;
  }, [value]);
}
