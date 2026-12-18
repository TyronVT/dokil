import { usePreventRemove } from '@react-navigation/native';
import { router } from 'expo-router';
import { AtSign, Check, Circle, Fingerprint, RotateCcw, Settings } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import { Button, Notice, Screen, Txt } from '../components';
import { BusyIcon } from '../components/BusyIcon';
import { FadeIn } from '../components/FadeIn';
import { fingerprintReady, finishSetup, loadDraft, openFingerprintSettings, startAgain } from '../features/wallet/setup';
import { useStage } from '../features/wallet/useStage';
import { bio } from '../lib/biometry';
import { errorText, hasCode } from '../lib/errors';
import { space, useTheme } from '../theme/tokens';

// Name may not be under this screen, because an unfinished setup opens here.
const changeName = () => router.dismissTo('/name');

const STEPS = [bio('Lock the wallet to your fingerprint', 'Lock the wallet to Face ID'), 'Open your account', 'Add your test money'];

/** `now` is the step being worked on. The ones before it are done. */
function Steps({ now }: { now: number }) {
  const t = useTheme();
  return (
    <FadeIn style={{ gap: space.l }}>
      {STEPS.map((label, i) => (
        <View
          key={label}
          accessible
          accessibilityLabel={`${label}, ${i < now ? 'done' : i === now ? 'in progress' : 'not started'}`}
          accessibilityLiveRegion={i === now ? 'polite' : 'none'}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}
        >
          <BusyIcon icon={i < now ? Check : Circle} busy={i === now} size={24} color={i > now ? t.control : t.text} />
          <Txt v={i === now ? 'bodyStrong' : 'body'} tone={i === now ? 'text' : 'text3'} style={{ flex: 1 }}>{label}</Txt>
        </View>
      ))}
      <Txt v="caption" tone="text3">This can take half a minute</Txt>
    </FadeIn>
  );
}

export default function Protect() {
  const stage = useStage();
  const [finger, setFinger] = useState<Awaited<ReturnType<typeof fingerprintReady>> | null>(null);
  const [working, setWorking] = useState(false);
  const [step, setStep] = useState(0);
  const [error, setError] = useState<{ text: string; handle: boolean; taken: boolean } | null>(null);
  const wasLost = useRef(false);

  useEffect(() => {
    const check = () => void fingerprintReady().then(setFinger);
    check();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') check(); });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (wasLost.current && stage === 'welcome') router.replace('/welcome');
    wasLost.current = stage === 'lost';
  }, [stage]);

  // Going back halfway would allow a second setup next to the running one.
  usePreventRemove(working, () => {});

  const run = async (work: () => Promise<unknown>) => {
    setError(null);
    try {
      await work();
    } catch (e) {
      setError({ text: errorText(e), handle: hasCode(e, 'HANDLE_TAKEN'), taken: hasCode(e, 'WALLET_TAKEN') });
    }
  };
  const protect = () => run(async () => {
    const draft = await loadDraft();
    if (!draft?.name || !draft.handle) return changeName();
    setStep(0);
    setWorking(true);
    try {
      await finishSetup(draft, (next) => setStep((s) => Math.max(s, next))); // a retry starts over, the list does not
    } finally {
      setWorking(false);
    }
  });

  const notice = error && (
    <Notice
      tone="danger"
      text={error.text}
      action={error.handle ? { label: 'Change handle', icon: AtSign, onPress: changeName } : undefined}
    />
  );

  if (stage === 'lost') {
    return (
      <Screen title="Start again" footer={<Button label="Start again" icon={RotateCcw} onPress={() => run(startAgain)} />}>
        <View style={{ gap: space.l, paddingBottom: space.l }}>
          {error?.taken ? (
            <>
              <Txt>This phone was signed out, and Dokil can't connect it to your old wallet again.</Txt>
              <Txt tone="text2">Starting again deletes that wallet and the money in it from this phone. A new wallet needs a new handle.</Txt>
            </>
          ) : (
            <>
              <Txt>
                {bio("Your fingerprints changed, so this phone can't open your old wallet.", "Face ID was set up again, so this phone can't open your old wallet.")}
              </Txt>
              <Txt tone="text2">The money in it can't be recovered. You can make a new wallet now. It needs a new handle.</Txt>
              {notice}
            </>
          )}
        </View>
      </Screen>
    );
  }

  return (
    <Screen
      title="Protect your money"
      back={!working && router.canGoBack()}
      footer={
        finger === 'ready' ? <Button label={bio('Use fingerprint', 'Use Face ID')} icon={Fingerprint} onPress={protect} />
        : finger === 'none-enrolled' ? <Button label="Open settings" icon={Settings} onPress={() => run(openFingerprintSettings)} />
        : undefined
      }
    >
      <View style={{ gap: space.l, paddingBottom: space.l }}>
        {finger === 'ready' && <Txt tone="text2">Only your {bio('fingerprint', 'Face ID')} can send money from this phone.</Txt>}
        {finger === 'none-enrolled' && (
          <Txt tone="text2">
            {bio(
              'Your fingerprint is what protects your money, and this phone has none saved yet. Add one in the settings, then come back here.',
              "Face ID is what protects your money, and it isn't set up on this phone yet. Set it up in Settings under Face ID & Passcode, then come back here.",
            )}
          </Txt>
        )}
        {finger === 'unsupported' && (
          <Txt tone="text2">
            {bio(
              "This phone has no fingerprint reader that Dokil can use, so it can't protect your money. Use Dokil on a phone that has one.",
              "Dokil can't use Face ID on this phone, so it can't protect your money. If Face ID is turned off for Dokil, turn it on in Settings, then come back here.",
            )}
          </Txt>
        )}
        {working && <Steps now={step} />}
        {notice}
      </View>
    </Screen>
  );
}
