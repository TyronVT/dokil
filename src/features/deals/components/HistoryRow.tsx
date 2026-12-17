import { useQuery } from '@tanstack/react-query';
import { Linking } from 'react-native';
import { Row } from '../../../components';
import { rpc } from '../../../lib/stellar';
import { meetBy } from '../../../lib/time';

/** The time comes from the network when there is a `tx`, and is left out while it is not known. */
export function HistoryRow({ text, at, tx }: { text: string; at?: string; tx?: string | null }) {
  const { data } = useQuery({
    queryKey: ['tx-time', tx],
    enabled: !!tx,
    staleTime: Infinity,
    queryFn: async () => {
      const found = await rpc.getTransaction(tx!);
      if (found.status === 'NOT_FOUND') throw new Error('NOT_FOUND');
      return found.createdAt * 1000;
    },
  });
  const when = at ?? data;
  return (
    <Row
      title={text}
      detail={when ? meetBy(new Date(when)) : undefined}
      rightDetail={tx ? 'View on Stellar' : undefined}
      onPress={tx ? () => Linking.openURL(`https://stellar.expert/explorer/testnet/tx/${tx}`) : undefined}
    />
  );
}
