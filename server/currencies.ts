export interface CurrencyInfo {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
  countries: string[];
}

export const SUPPORTED_CURRENCIES: CurrencyInfo[] = [
  { code: 'XOF', name: 'Franc CFA BCEAO', symbol: 'FCFA', decimals: 0, countries: ['BJ', 'BF', 'CI', 'GW', 'ML', 'NE', 'SN', 'TG'] },
  { code: 'XAF', name: 'Franc CFA BEAC', symbol: 'FCFA', decimals: 0, countries: ['CM', 'CF', 'TD', 'CG', 'GQ', 'GA'] },
  { code: 'EUR', name: 'Euro', symbol: '€', decimals: 2, countries: ['FR', 'BE', 'DE', 'ES', 'IT', 'PT', 'NL', 'LU'] },
  { code: 'USD', name: 'Dollar américain', symbol: '$', decimals: 2, countries: ['US'] },
  { code: 'GBP', name: 'Livre sterling', symbol: '£', decimals: 2, countries: ['GB'] },
  { code: 'CAD', name: 'Dollar canadien', symbol: 'CA$', decimals: 2, countries: ['CA'] },
  { code: 'NGN', name: 'Naira nigérian', symbol: '₦', decimals: 2, countries: ['NG'] },
  { code: 'GHS', name: 'Cedi ghanéen', symbol: 'GH₵', decimals: 2, countries: ['GH'] },
  { code: 'MAD', name: 'Dirham marocain', symbol: 'MAD', decimals: 2, countries: ['MA'] },
  { code: 'CNY', name: 'Yuan chinois', symbol: '¥', decimals: 2, countries: ['CN'] },
  { code: 'CHF', name: 'Franc suisse', symbol: 'CHF', decimals: 2, countries: ['CH'] },
];

export const CURRENCY_MAP = Object.fromEntries(SUPPORTED_CURRENCIES.map((c) => [c.code, c]));

export function isValidCurrency(code: string): boolean {
  return Boolean(CURRENCY_MAP[String(code).toUpperCase()]);
}

export function getCurrencyInfo(code?: string): CurrencyInfo {
  const upper = String(code || 'EUR').toUpperCase();
  return CURRENCY_MAP[upper] ?? CURRENCY_MAP.EUR;
}

export function suggestCurrencyForCountry(countryCode?: string): string {
  const upper = String(countryCode || '').toUpperCase();
  const found = SUPPORTED_CURRENCIES.find((c) => c.countries.includes(upper));
  return found ? found.code : 'EUR';
}

export function roundForCurrency(amount: number, currency = 'EUR'): number {
  const info = getCurrencyInfo(currency);
  const factor = Math.pow(10, info.decimals);
  return Math.round((Number(amount) || 0) * factor) / factor;
}
