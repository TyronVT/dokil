const ESCROW_FEE_BPS = 30;

export const CURRENCIES: { code: string; name: string; sign: string }[] = [
  { code: 'USD', name: 'US dollar', sign: '$' },
  { code: 'EUR', name: 'Euro', sign: '€' },
  { code: 'GBP', name: 'British pound', sign: '£' },
  { code: 'CAD', name: 'Canadian dollar', sign: 'CA$' },
  { code: 'BRL', name: 'Brazilian real', sign: 'R$' },
  { code: 'JPY', name: 'Japanese yen', sign: '¥' },
  { code: 'CNY', name: 'Chinese yuan', sign: 'CN¥' },
  { code: 'MXN', name: 'Mexican peso', sign: 'MX$' },
  { code: 'KRW', name: 'South Korean won', sign: '₩' },
  { code: 'TRY', name: 'Turkish lira', sign: '₺' },
  { code: 'ARS', name: 'Argentine peso', sign: 'AR$' },
  { code: 'PEN', name: 'Peruvian sol', sign: 'S/' },
  { code: 'CLP', name: 'Chilean peso', sign: 'CL$' },
  { code: 'CRC', name: 'Costa Rican colón', sign: '₡' },
  { code: 'COP', name: 'Colombian peso', sign: 'CO$' },
  { code: 'HKD', name: 'Hong Kong dollar', sign: 'HK$' },
  { code: 'INR', name: 'Indian rupee', sign: '₹' },
  { code: 'NGN', name: 'Nigerian naira', sign: '₦' },
  { code: 'PHP', name: 'Philippine peso', sign: '₱' },
  { code: 'ZAR', name: 'South African rand', sign: 'R' },
  { code: 'KES', name: 'Kenyan shilling', sign: 'KSh' },
];

const EURO = ['AT', 'BE', 'BG', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK'];
const REGIONS: Record<string, string> = {
  GB: 'GBP', CA: 'CAD', BR: 'BRL', JP: 'JPY', CN: 'CNY', MX: 'MXN', KR: 'KRW', TR: 'TRY', AR: 'ARS', PE: 'PEN',
  CL: 'CLP', CR: 'CRC', CO: 'COP', HK: 'HKD', IN: 'INR', NG: 'NGN', PH: 'PHP', ZA: 'ZAR', KE: 'KES',
};

/** Rounds half up. The 15 digits undo binary noise, so 1.005 becomes 1.01. */
function round(n: number, places: number) {
  const scale = 10 ** places;
  return Math.round(Number((n * scale).toPrecision(15))) / scale;
}
/** Grouped by hand, because Hermes does not have all of Intl. */
function group(n: number, places: number) {
  const [whole, rest] = round(n, places).toFixed(places).split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, ',');
  return rest ? `${grouped}.${rest}` : grouped;
}

export const sign = (code: string) => CURRENCIES.find((c) => c.code === code)?.sign ?? `${code} `;
export const decimals = (code: string) => (code === 'JPY' || code === 'KRW' || code === 'CLP' ? 0 : 2);

export function splitMoney(n: number, code: string) {
  const number = group(Math.abs(n), decimals(code));
  return { sign: (n < 0 && /[1-9]/.test(number) ? '−' : '') + sign(code), number };
}
/** "₱1,250.00" */
export function money(n: number, code: string) {
  const parts = splitMoney(n, code);
  return parts.sign + parts.number;
}

/** `rate` is USD for 1 unit. USDC has 7 decimals on the network. */
export const toUsdc = (n: number, rate: number) => round(n * rate, 7);
export const fromUsdc = (n: number, rate: number) => n / rate;
/** "1.56 USDC" */
export const usdc = (n: number) => `${group(n, 2)} USDC`;
/** What is left when an escrow pays out. */
export const afterFee = (n: number) => round(n * (1 - ESCROW_FEE_BPS / 10_000), 7);

/** Required inside, so plain node can load this file for the tests. */
const phoneRegion = () => (require('expo-localization') as typeof import('expo-localization')).getLocales()[0]?.regionCode;

/** The currency to start with, from the phone's region. Dollars when we have no rate for it. */
export const regionCurrency = (region = phoneRegion()) =>
  region && EURO.includes(region) ? 'EUR' : REGIONS[region ?? ''] ?? 'USD';
