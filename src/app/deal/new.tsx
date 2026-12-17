import AsyncStorage from '@react-native-async-storage/async-storage';
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { getLocales } from 'expo-localization';
import { router } from 'expo-router';
import { ArrowRight, DollarSign, Plus, Share2 } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Deal } from '../../../supabase/functions/api/contract';
import { Button, Field, Notice, Screen, Txt } from '../../components';
import { createDeal, shareDeal } from '../../features/deals/actions';
import { DealCode } from '../../features/deals/components/DealCode';
import { useNow } from '../../features/deals/components/useNow';
import { useMe } from '../../features/wallet/useMe';
import { ApiError, errorText } from '../../lib/api';
import { afterFee, decimals, money } from '../../lib/money';
import { meetBy as meetByText } from '../../lib/time';
import { space } from '../../theme/tokens';

const DRAFT = 'dokil.new-deal.v1';
const DAY_MS = 24 * 60 * 60 * 1000;
const point = getLocales()[0]?.decimalSeparator ?? '.';

/** Digits and one decimal sign, as this phone writes numbers. */
function cleanPrice(typed: string, places: number) {
  const [whole, ...rest] = typed.split('').filter((c) => c === point || (c >= '0' && c <= '9')).join('').split(point);
  const start = whole.slice(0, 9);
  return rest.length && places ? `${start}${point}${rest.join('').slice(0, places)}` : start;
}

/** `currency` belongs to the price, so the same number never comes back as another amount. */
type Draft = { title: string; price: string; currency: string | null; meetBy: string | null };
const EMPTY: Draft = { title: '', price: '', currency: null, meetBy: null };

export default function NewDeal() {
  const { profile } = useMe();
  const now = useNow();
  const [draft, setDraft] = useState<Draft | null>(null);
  const { title, price, currency: chosen, meetBy: meetByIso } = draft ?? EMPTY;
  const currency = chosen ?? profile?.currency ?? 'USD';
  const [tomorrow] = useState(() => new Date(Date.now() + DAY_MS));
  const meetBy = meetByIso ? new Date(meetByIso) : tomorrow;
  const [problem, setProblem] = useState<{ text: string; noRate: boolean } | null>(null);
  const [made, setMade] = useState<Deal | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(DRAFT).then((saved) => JSON.parse(saved ?? 'null') as Draft | null, () => null).then((saved) =>
      setDraft(saved ? { ...saved, meetBy: saved.meetBy && Date.parse(saved.meetBy) > Date.now() ? saved.meetBy : null } : EMPTY));
  }, []);
  const change = (part: Partial<Draft>) => {
    const next = { ...draft ?? EMPTY, ...part };
    setDraft(next);
    void AsyncStorage.setItem(DRAFT, JSON.stringify(next));
  };

  const amount = Number(price.replace(point, '.')) || 0;
  const passed = meetBy.getTime() <= now;

  const pickTime = (day: Date) => DateTimePickerAndroid.open({
    mode: 'time', value: day, onValueChange: (_, at) => change({ meetBy: at.toISOString() }),
  });
  const pickDay = () => DateTimePickerAndroid.open({
    mode: 'date',
    value: meetBy,
    minimumDate: new Date(),
    onValueChange: (_, day) => {
      change({ meetBy: day.toISOString() });
      pickTime(day);
    },
  });

  async function create() {
    setProblem(null);
    try {
      setMade(await createDeal({ title: title.trim(), price: amount, currency, meetBy: meetBy.toISOString() }));
      void AsyncStorage.removeItem(DRAFT);
    } catch (e) {
      const noRate = e instanceof ApiError && (e.code === 'RATE_MISSING' || e.code === 'RATE_OLD');
      setProblem({ text: errorText(e), noRate: noRate && currency !== 'USD' });
    }
  }

  if (made) {
    return (
      <Screen
        title="Deal ready"
        back
        footer={<Button label="Share" icon={Share2} onPress={() => shareDeal(made)} />}
      >
        <View style={styles.made}>
          <Txt tone="text2" style={styles.center}>Send this to the person paying. They open the link, scan the code or type it in.</Txt>
          <DealCode code={made.code} large />
          <Button
            kind="quiet"
            label="See the deal"
            icon={ArrowRight}
            onPress={() => router.replace({ pathname: '/deal/[code]', params: { code: made.code } })}
          />
        </View>
      </Screen>
    );
  }

  if (!draft) return <Screen title="New deal" back />;

  return (
    <Screen
      title="New deal"
      back
      footer={
        <Button label="Create deal" icon={Plus} disabled={!title.trim() || amount <= 0 || passed} onPress={create} />
      }
    >
      <View style={styles.form}>
        <Field label="What is it?" placeholder="Bike helmet" value={title} onChangeText={(text) => change({ title: text })} maxLength={60} autoCapitalize="sentences" />
        <View style={styles.price}>
          <Field
            label="Price"
            placeholder={money(0, currency)}
            value={price}
            // Many number keyboards only offer a dot, also where a comma is the decimal sign.
            onChangeText={(typed) => change({ price: cleanPrice(typed.replace(/\./g, point), decimals(currency)), currency })}
            keyboardType="decimal-pad"
            accessibilityHint={`In ${currency}`}
          />
          <Txt v="caption" tone="text3" tab accessibilityLiveRegion="polite">
            {amount > 0
              ? `You receive ${money(afterFee(amount), currency)}. The escrow service keeps 0.3%`
              : `In ${currency}. The escrow service keeps 0.3%`}
          </Txt>
        </View>
        <Field
          label="Meet by"
          value={meetByText(meetBy)}
          onPress={pickDay}
          error={passed ? 'That time has passed. Pick a later one' : null}
          hint="After this time, the payer can take the money back"
        />
        {problem ? (
          <Notice
            tone="danger"
            text={problem.text}
            action={problem.noRate
              ? {
                label: 'Price it in US dollars',
                icon: DollarSign,
                onPress: () => {
                  change({ currency: 'USD', price: '' }); // the same number in another currency would be a different price
                  setProblem(null);
                },
              }
              : undefined}
          />
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  form: { gap: space.xl, paddingTop: space.s, paddingBottom: space.l },
  price: { gap: space.s },
  made: { gap: space.xl, alignItems: 'center', paddingTop: space.s, paddingBottom: space.l },
  center: { textAlign: 'center' },
});
