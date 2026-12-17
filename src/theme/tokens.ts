import { useColorScheme } from 'react-native';

/** Sides. Fills only, identical in both modes, always with `onSide` text or icons on top. */
export const side = { you: '#FFB690', them: '#A3B5FF', meet: '#E3B3D2', onSide: '#141216' } as const;

const dark = {
  bg: '#0E0D0F', surface: '#18171A', raised: '#222024',
  line: '#2B292E', control: '#716D77',
  text: '#F6F4F7', text2: '#B9B5BE', text3: '#928D98',
  ink: '#F6F4F7', onInk: '#141216',
  danger: '#FF8078', scrim: 'rgba(6,5,7,0.6)',
};
const light: typeof dark = {
  bg: '#F5F4F6', surface: '#FFFFFF', raised: '#FFFFFF',
  line: '#E6E3E8', control: '#89848F',
  text: '#171519', text2: '#55515A', text3: '#6B6671',
  ink: '#171519', onInk: '#FFFFFF',
  danger: '#BE2A22', scrim: 'rgba(23,21,25,0.32)',
};
export type Palette = typeof dark;
export const useTheme = (): Palette => (useColorScheme() === 'light' ? light : dark);

export const radius = { control: 12, card: 18, sheet: 24 } as const;
export const space = { xs: 4, s: 8, m: 12, l: 16, xl: 24, xxl: 40, screen: 20 } as const;
export const hit = { min: 48, primary: 56 } as const;

export const font = {
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
} as const;

export const type = {
  amount: { fontFamily: font.semibold, fontSize: 64, lineHeight: 72, letterSpacing: -2 },
  title: { fontFamily: font.bold, fontSize: 28, lineHeight: 34, letterSpacing: -0.6 },
  heading: { fontFamily: font.semibold, fontSize: 20, lineHeight: 26, letterSpacing: -0.2 },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 24, letterSpacing: 0 },
  bodyStrong: { fontFamily: font.semibold, fontSize: 16, lineHeight: 24, letterSpacing: 0 },
  button: { fontFamily: font.semibold, fontSize: 17, lineHeight: 22, letterSpacing: -0.1 },
  caption: { fontFamily: font.medium, fontSize: 13, lineHeight: 18, letterSpacing: 0 },
} as const;
/** Add to every Text that shows an amount, a rate, a countdown or a code. */
export const tabular = { fontVariant: ['tabular-nums' as const] };
