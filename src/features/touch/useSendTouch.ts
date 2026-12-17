import { useState } from 'react';
import type { TouchProof } from '../../../modules/dokil-nfc';
import { useTouchReader } from '../../hooks/useTouch';

/** Looks for the other phone while `active`, until there is a proof. `reset` looks again. */
export function useSendTouch({ active }: { active: boolean }) {
  const [proof, setProof] = useState<TouchProof | null>(null);
  const [miss, setMiss] = useState<'LOST' | 'NOT_READY' | null>(null);
  useTouchReader(active && !proof, setProof, setMiss);
  const reset = () => {
    setProof(null);
    setMiss(null);
  };
  return { proof, miss, reset };
}
