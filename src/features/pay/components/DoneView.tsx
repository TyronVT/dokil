import { Check, ExternalLink, type LucideIcon } from 'lucide-react-native';
import { useEffect } from 'react';
import { BackHandler, Linking } from 'react-native';
import { Amount, Button } from '../../../components';
import { usdc as usdcText } from '../../../lib/money';
import { local } from './local';

type Details = { usdc: number; currency: string; rate: number | null; txHash: string | null };

/** The amount and the link, for a screen that already shows a `TouchStage`. */
export function DoneDetails({ usdc, currency, rate, txHash }: Details) {
  const shown = local(usdc, currency, rate);
  return (
    <>
      <Amount value={shown.value} currency={shown.currency} sub={usdcText(usdc)} />
      {txHash ? (
        <Button
          kind="quiet"
          icon={ExternalLink}
          label="View on Stellar"
          onPress={() => Linking.openURL(`https://stellar.expert/explorer/testnet/tx/${txHash}`)}
        />
      ) : null}
    </>
  );
}

/** Android's back does the same as this button, so nobody lands on a step that is over. */
export function DoneFooter({ onDone, label = 'Done', icon = Check }: { onDone: () => void; label?: string; icon?: LucideIcon }) {
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onDone();
      return true;
    });
    return () => sub.remove();
  }, [onDone]);
  return <Button label={label} icon={icon} onPress={onDone} />;
}
