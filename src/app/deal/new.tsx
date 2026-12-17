import AsyncStorage from '@react-native-async-storage/async-storage';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { getLocales } from 'expo-localization';
import { router } from 'expo-router';
import { ArrowRight, Check, DollarSign, Plus, Share2 } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, useColorScheme, View } from 'react-native';
import type { Deal } from '../../../supabase/functions/api/contract';
import { Button, Field, Notice, Screen, Sheet, Txt } from '../../components';
import { createDeal, shareDeal } from '../../features/deals/actions';
import { DealCode } from '../../features/deals/components/DealCode';
import { useNow } from '../../features/deals/components/useNow';
import { useMe } from '../../features/wallet/useMe';
import { ApiError, errorText } from '../../lib/api';
import { afterFee, decimals, money } from '../../lib/money';
import { meetBy as meetByText } from '../../lib/time';
import { space, useTheme } from '../../theme/tokens';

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
  const t = useTheme();
  const scheme = useColorScheme() === 'light' ? 'light' : 'dark'; // as useTheme decides
  const [picking, setPicking] = useState<Date | null>(null); // iOS only: the time on the wheel while the sheet is open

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
    mode: 'time', value: day, onChange: (e, at) => { if (e.type === 'set' && at) change({ meetBy: at.toISOString() }); },
  });
  // iOS has no dialog API, so the picker sits in a sheet. A passed time starts at now, so confirming never keeps it.
  const pickIos = () => setPicking(new Date(Math.max(meetBy.getTime(), Date.now())));
  const pickDay = () => Platform.OS === 'ios' ? pickIos() : DateTimePickerAndroid.open({
    mode: 'date',
    value: meetBy,
    minimumDate: new Date(),
    onChange: (e, day) => {
      if (e.type !== 'set' || !day) return;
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
        {Platform.OS === 'ios' ? (
          <Sheet open={!!picking} onClose={() => setPicking(null)}>
            <View style={styles.sheet}>
              <Txt v="heading" accessibilityRole="header">Meet by</Txt>
              {/* Inline: day taps and sideways month swipes do not fight the sheet's downward drag. */}
              <DateTimePicker
                mode="datetime"
                display="inline"
                value={picking ?? meetBy}
                minimumDate={new Date()}
                themeVariant={scheme}
                accentColor={t.ink}
                onChange={(e, at) => { if (e.type === 'set' && at) setPicking(at); }}
              />
              <Button
                label="Set time"
                icon={Check}
                onPress={() => {
                  if (picking) change({ meetBy: picking.toISOString() });
                  setPicking(null);
                }}
              />
            </View>
          </Sheet>
        ) : null}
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
  sheet: { gap: space.xl },
});
