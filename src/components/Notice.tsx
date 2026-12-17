import type { LucideIcon } from 'lucide-react-native';
import { radius, space, useTheme } from '../theme/tokens';
import { Button } from './Button';
import { FadeIn } from './FadeIn';
import { Txt } from './Txt';

type Props = {
  text: string;
  tone?: 'plain' | 'danger';
  action?: { label: string; icon: LucideIcon; onPress: () => unknown };
};

export function Notice({ text, tone = 'plain', action }: Props) {
  const t = useTheme();
  return (
    <FadeIn
      key={text}
      accessibilityLiveRegion="polite"
      style={{ padding: space.l, gap: space.s, borderRadius: radius.card, borderWidth: 1, borderColor: t.line, backgroundColor: t.surface }}>
      <Txt tab tone={tone === 'danger' ? 'danger' : 'text2'} accessibilityRole={tone === 'danger' ? 'alert' : undefined}>{text}</Txt>
      {action && <Button kind="outlined" {...action} />}
    </FadeIn>
  );
}
