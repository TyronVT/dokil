import { type } from '../theme/tokens';

/** "1250.5" to "1,250.5". Keeps what was typed, such as a trailing point. */
export function groupDigits(raw: string): string {
  const [whole, rest] = raw.split('.');
  const grouped = (whole || '0').replace(/\B(?=(\d{3})+$)/g, ',');
  return rest === undefined ? grouped : `${grouped}.${rest}`;
}

/** Width at font size 1, from the Plus Jakarta Sans 600 advances. Ignores the tight spacing, which leaves a margin. */
const ems = (text: string) =>
  Array.from(text).reduce((sum, c) => sum + (/\d/.test(c) ? 0.6 : /[.,\s]/.test(c) ? 0.35 : 0.8), 0);

/** The font size that keeps `text` on one line. Below 40 only when 40 would be cut off. */
export function fitSize(text: string, width: number, fontScale: number): number {
  return Math.min(type.amount.fontSize, Math.floor(width / (ems(text) * Math.min(fontScale, 1.3))));
}

export function typeKey(value: string, key: string, decimals: number): string {
  if (key === 'back') return value.slice(0, -1);
  if (key === '.') return decimals === 0 || value.includes('.') ? value : `${value || '0'}.`;
  const [whole, rest] = value.split('.');
  if (rest !== undefined) return rest.length < decimals ? value + key : value;
  if (whole === '' || whole === '0') return key;
  return whole.length < 9 ? value + key : value;
}
