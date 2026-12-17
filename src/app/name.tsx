import { router } from 'expo-router';
import { ArrowRight } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Field, Notice, Screen } from '../components';
import { CurrencyField } from '../features/wallet/components/CurrencyField';
import { checkHandle, type Draft, loadDraft, saveDraft, suggestHandle } from '../features/wallet/setup';
import { errorText } from '../lib/api';
import { regionCurrency } from '../lib/money';
import { space } from '../theme/tokens';

export default function Name() {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [checked, setChecked] = useState<{ handle: string; problem: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const handle = draft?.handle ?? '';
  const result = checked?.handle === handle ? checked : null;

  useEffect(() => {
    const empty = { name: '', handle: '', currency: regionCurrency() };
    loadDraft().catch(() => null).then((saved) => setDraft(saved ?? empty));
  }, []);

  useEffect(() => {
    if (!handle) return;
    let current = true;
    const timer = setTimeout(() => {
      checkHandle(handle).then(
        (problem) => { if (current) setChecked({ handle, problem }); },
        () => {}, // Next checks again and says why it failed
      );
    }, 400);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [handle]);

  if (!draft) return <Screen title="Your name" back={router.canGoBack()} />;

  const change = (part: Partial<Draft>) => {
    const next = { ...draft, ...part };
    setDraft(next);
    setError(null);
    void saveDraft(next);
  };
  const typeName = (name: string) => {
    const untouched = !handle || handle === suggestHandle(draft.name);
    change({ name, handle: untouched ? suggestHandle(name) : handle });
  };
  const next = async () => {
    setError(null);
    try {
      const problem = await checkHandle(handle);
      setChecked({ handle, problem });
      if (problem) return;
      await saveDraft({ ...draft, ready: true });
      router.push('/protect');
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <Screen
      title="Your name"
      back={router.canGoBack()}
      footer={
        <Button label="Next" icon={ArrowRight} disabled={!draft.name.trim() || !handle || !!result?.problem} onPress={next} />
      }
    >
      <View style={{ gap: space.xl, paddingBottom: space.l }}>
        <Field
          label="Name"
          value={draft.name}
          onChangeText={typeName}
          hint="People see this when you pay them"
          maxLength={40}
          autoCapitalize="words"
          autoComplete="name"
          autoCorrect={false}
        />
        <Field
          label="Handle"
          value={handle}
          onChangeText={(typed) => change({ handle: typed.trim().toLowerCase() })}
          error={result?.problem}
          hint={result ? 'This handle is free' : 'Others type it to choose you as the collector'}
          maxLength={20}
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect={false}
        />
        <CurrencyField value={draft.currency} onChange={(currency) => change({ currency })} />
        {error && <Notice tone="danger" text={error} />}
      </View>
    </Screen>
  );
}
