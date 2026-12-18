import { Txt } from '../../../components';
import { Press } from '../../../components/Press';
import { phoneKind } from '../../../lib/biometry';
import { hit } from '../../../theme/tokens';

/** The way out when the two phones are different kinds. `who` is the person holding the other one. */
export function CodeInstead({ who, onPress }: { who: 'Receiver' | 'Sender'; onPress: () => void }) {
  return (
    <Press onPress={onPress} style={{ minHeight: hit.min, justifyContent: 'center' }}>
      <Txt tone="text2" style={{ textAlign: 'center' }}>{`${who} not on ${phoneKind}? Use a code instead`}</Txt>
    </Press>
  );
}
