import Constants from 'expo-constants';
import { Check, Nfc } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import DokilNfc from '../../modules/dokil-nfc';
import { Button, Card, Field, Notice, Row, Screen, Sheet, Txt } from '../components';
import { useNfcStatus } from '../features/touch/useNfcStatus';
import { CurrencyField } from '../features/wallet/components/CurrencyField';
import { useMe } from '../features/wallet/useMe';
import { updateProfile } from '../features/wallet/useProfileEdit';
import { errorText } from '../lib/api';
import { bio } from '../lib/biometry';
import { space } from '../theme/tokens';

const NFC = {
  ready: 'On. This phone is ready to touch',
  off: 'Off. Turn it on to touch phones',
  unsupported: "This phone doesn't have NFC. Use a code to pay instead",
};

export default function Settings() {
  const { profile } = useMe();
  const nfc = useNfcStatus();
  const [typed, setTyped] = useState<string | null>(null); // kept when the sheet is closed halfway
  const [editing, setEditing] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [newCurrency, setNewCurrency] = useState<string | null>(null);
  const [currencyError, setCurrencyError] = useState<string | null>(null);
  if (!profile) return <Screen title="Settings" back />;

  const name = typed ?? profile.name;
  const saveName = async () => {
    setNameError(null);
    try {
      await updateProfile({ name: name.trim() });
      setTyped(null);
      setEditing(false);
    } catch (e) {
      setNameError(errorText(e));
    }
  };
  const saveCurrency = async (currency: string) => {
    setCurrencyError(null);
    setNewCurrency(currency);
    try {
      await updateProfile({ currency });
    } catch (e) {
      setCurrencyError(errorText(e));
    } finally {
      setNewCurrency(null);
    }
  };

  return (
    <Screen title="Settings" back>
      <View style={{ gap: space.xl, paddingBottom: space.l }}>
        <Field
          label="Name"
          value={profile.name}
          hint={`Your handle is ${profile.handle}`}
          onPress={() => {
            setNameError(null);
            setEditing(true);
          }}
        />
        <CurrencyField value={newCurrency ?? profile.currency} onChange={saveCurrency} />
        {currencyError && <Notice tone="danger" text={currencyError} />}
        <View>
          <Row title="NFC" detail={NFC[nfc]} />
          {nfc === 'off' && (
            <Button kind="outlined" label="Turn on NFC" icon={Nfc} onPress={() => DokilNfc.openNfcSettings()} />
          )}
          <Row title="Network" detail="Test network. This money isn't real" />
          <Row title="Version" detail={Constants.expoConfig?.version} />
        </View>
        <Card>
          <Txt v="bodyStrong">This wallet can't move to another phone</Txt>
          <Txt tone="text2">
            {bio(
              "If you lose this phone, delete the app or change the fingerprints saved on it, the money in this wallet can't be recovered.",
              "If you lose this phone, delete the app or set up Face ID again, the money in this wallet can't be recovered.",
            )}
          </Txt>
        </Card>
      </View>
      <Sheet open={editing} onClose={() => setEditing(false)}>
        <View style={{ gap: space.xl }}>
          <Txt v="heading" accessibilityRole="header">Change your name</Txt>
          <Field
            label="Name"
            value={name}
            onChangeText={setTyped}
            error={nameError}
            maxLength={40}
            autoCapitalize="words"
            autoComplete="name"
            autoCorrect={false}
          />
          <Button label="Save" icon={Check} disabled={!name.trim()} onPress={saveName} />
        </View>
      </Sheet>
    </Screen>
  );
}
