import { useKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { ArrowRight, Nfc, RotateCw } from 'lucide-react-native';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import DokilNfc from '../../../modules/dokil-nfc';
import { Button, Txt } from '../../components';
import { isMoving, isOnHold, mainAction, priceRate, statusText } from '../../features/deals/components/dealView';
import { NeedsNfc } from '../../features/deals/components/NeedsNfc';
import { openDeal } from '../../features/deals/components/openDeal';
import { useNow } from '../../features/deals/components/useNow';
import { useDeal } from '../../features/deals/useDeals';
import { DoneDetails, DoneFooter, TouchStage } from '../../features/pay/components';
import { useNfcStatus } from '../../features/touch/useNfcStatus';
import { useReceive } from '../../features/touch/useReceive';
import { useMe } from '../../features/wallet/useMe';
import { phoneKind } from '../../lib/biometry';
import { afterFee } from '../../lib/money';
import { playNote } from '../../lib/sound';

const goHome = () => router.dismissTo('/');

export default function HandOver() {
  useKeepAwake();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useMe();
  const now = useNow();
  const nfc = useNfcStatus();
  const { deal, error: loadError, refetch } = useDeal(id);
  const open = deal?.status === 'locked';
  const { state, who, missed, error, retry } = useReceive({ kind: 'release', dealId: id, enabled: open && nfc !== 'unsupported' });

  useEffect(() => {
    if (state === 'touched') void playNote('receive');
  }, [state]);

  const ended = !!deal && ['refunding', 'refunded', 'cancelled'].includes(deal.status);
  useEffect(() => {
    if (ended) openDeal(deal.code);
  }, [ended]);

  if (nfc === 'unsupported') {
    return (
      <NeedsNfc
        title="Hand over"
        next={`You can cancel the deal on its page. ${deal?.payer_name ?? 'The payer'} then gets the money back.`}
      />
    );
  }

  const paid = deal?.status === 'released';
  const moving = !!deal && isMoving(deal);
  const held = !!deal && isOnHold(deal);
  const stuck = held || (moving && mainAction(deal, profile?.id ?? '', now) === 'tryAgain');
  const broken = open && state === 'error';
  const off = open && nfc === 'off' && state !== 'touched';
  const collector = deal?.collector_name ?? undefined;

  const text = !deal ? loadError
    : paid || moving || held ? statusText(deal, deal.seller_id, now)
    : state === 'touched' ? `${who ?? collector} is confirming`
    : off ? 'NFC is off. Turn it on so the phones can touch'
    : broken ? error
    : state === 'preparing' ? null
    : missed ?? 'Hold your phones back to back';

  const footer = paid ? <DoneFooter onDone={goHome} />
    : stuck ? <Button label="See the deal" icon={ArrowRight} onPress={() => openDeal(deal.code)} />
    : off ? <Button label="Turn on NFC" icon={Nfc} onPress={() => DokilNfc.openNfcSettings()} />
    : broken || (!deal && loadError) ? <Button label="Try again" icon={RotateCw} onPress={deal ? retry : refetch} />
    : null;

  return (
    <TouchStage
      title="Hand over"
      flow="in"
      back={!paid}
      state={paid ? 'done' : held || broken ? 'failed' : moving || state === 'touched' ? 'met' : 'waiting'}
      pulse={moving || state === 'touched'}
      you={profile?.name}
      them={collector}
      text={text}
      footer={footer}
    >
      {paid ? (
        <DoneDetails
          usdc={afterFee(deal.usdc_amount ?? 0)}
          currency={deal.price_currency}
          rate={priceRate(deal)}
          txHash={deal.release_tx}
        />
      ) : open && state === 'ready' && !off ? (
        <>
          <Txt tone="text2" style={styles.center}>
            {missed ? 'Hold your phones back to back to try again' : `Let ${collector} look it over first`}
          </Txt>
          <Txt v="caption" tone="text3" style={styles.center}>{phoneKind === 'iPhone' ? 'Both phones must be iPhones' : 'Both phones must be Android'}</Txt>
        </>
      ) : null}
    </TouchStage>
  );
}

const styles = StyleSheet.create({ center: { textAlign: 'center' } });
