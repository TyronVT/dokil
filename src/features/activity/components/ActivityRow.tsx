import { PersonCircle, Row } from '../../../components';
import { money, usdc } from '../../../lib/money';
import { local } from '../../pay/components';
import type { ActivityItem } from '../useActivity';

type Props = { item: ActivityItem; when: string; currency: string; rate: number | null };

const word = ({ status, direction }: ActivityItem) => {
  if (status === 'pending') return 'Checking';
  if (status === 'failed') return direction === 'in' ? 'Not received' : 'Not sent';
  if (status === 'refunded') return 'Returned';
  return direction === 'in' ? 'Received' : 'Sent';
};

/** Except for deals, the large amount uses today's rate, so the USDC that really moved is always under it. */
export function ActivityRow({ item, when, currency, rate }: Props) {
  const now = local(item.usdc, currency, rate);
  const amount = item.price ? money(item.price.amount, item.price.currency) : money(now.value, now.currency);
  const sign = item.status === 'failed' ? '' : item.direction === 'in' ? '+' : '−';
  return (
    <Row
      left={<PersonCircle name={item.person} side="them" />}
      title={item.person}
      detail={`${item.reason}, ${when}`}
      right={sign + amount}
      rightDetail={`${word(item)}, ${usdc(item.usdc)}`}
    />
  );
}
