import { Undo2, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { Deal } from '../../../../supabase/functions/api/contract';
import { Button, Notice, Sheet, Txt } from '../../../components';
import { errorText } from '../../../lib/api';
import { afterFee, money } from '../../../lib/money';
import { space } from '../../../theme/tokens';
import { cancelDeal, refundDeal } from '../actions';

type Props = { deal: Deal; me: string; open: boolean; onClose: () => void };

/** The last look before a deal ends without a handover: who gets the money back, and how much. */
export function MoneyBackSheet({ deal, me, open, onClose }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const iPay = me === deal.payer_id;
  const locked = deal.status === 'locked';
  const back = money(afterFee(deal.price_amount), deal.price_currency);

  // The page shows the progress from here, also when the other person was faster.
  useEffect(() => {
    setError(null);
    onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deal.status]);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await (locked ? refundDeal(deal.id) : cancelDeal(deal.id));
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onClose={onClose} locked={busy}>
      <View style={{ gap: space.m }}>
        <Txt v="heading" accessibilityRole="header">{locked && iPay ? 'Take the money back' : 'Cancel this deal'}</Txt>
        <Txt tone="text2" tab>
          {!locked ? 'No money is locked yet, so nothing moves. The code will stop working.'
            : `${iPay ? 'You get' : `${deal.payer_name} gets`} back ${back}. The escrow service keeps 0.3%`}
        </Txt>
        {error ? <Notice tone="danger" text={error} /> : null}
        <View style={{ marginTop: space.m }}>
          <Button
            label={locked && iPay ? 'Take it back' : 'Cancel deal'}
            icon={locked && iPay ? Undo2 : X}
            busy={busy}
            onPress={confirm}
          />
        </View>
      </View>
    </Sheet>
  );
}
