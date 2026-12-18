import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Screen, Skeleton, TouchScene, Txt } from '../../../components';
import { space } from '../../../theme/tokens';

type Props = {
  state: 'waiting' | 'met' | 'done' | 'failed';
  /** `out` when this phone pays, `in` when it is paid. */
  flow: 'out' | 'in';
  /** Waiting for the other person, so `met` sends out rings. */
  pulse?: boolean;
  /** Names of the two sides, as soon as they are known. They give the initials. */
  you?: string;
  them?: string;
  /** One line under the scene. null while there is nothing to say yet. */
  text: string | null;
  title?: string;
  back?: boolean | (() => void);
  footer?: ReactNode;
  children?: ReactNode;
};

/** The touch scene with one line of text. Keep it mounted from waiting to done so the scene plays through. */
export function TouchStage({ state, flow, pulse, you, them, text, title, back, footer, children }: Props) {
  const { height } = useWindowDimensions();
  return (
    <Screen title={title} back={back} footer={footer}>
      <TouchScene state={state} flow={flow} pulse={pulse} you={you} them={them} height={Math.min(420, Math.max(300, height * 0.46))} />
      <View style={styles.below}>
        <View style={styles.center} accessibilityLiveRegion="polite">
          {text === null
            ? <Skeleton width={240} height={26} />
            : <Txt v="heading" style={styles.text}>{text}</Txt>}
        </View>
        {children}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  below: { gap: space.s, paddingBottom: space.l },
  center: { alignItems: 'center' },
  text: { textAlign: 'center' },
});
