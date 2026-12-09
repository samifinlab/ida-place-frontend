import { formatIsoDay } from '@/lib/iso-date';

/** Montant + « DA », séparateurs de la langue (même idiome que l'écran Dossiers). */
export function formatDzd(amount: number | undefined, locale: string): string {
  if (amount === undefined) return '';
  try {
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(amount)} DA`;
  } catch {
    return `${amount.toLocaleString()} DA`;
  }
}

/** Jour `AAAA-MM-JJ` (déjà calculé à l'heure d'Alger par le serveur) → JJ/MM/AAAA selon la langue. */
export function formatDay(day: string | undefined, locale: string): string {
  return day ? formatIsoDay(day, locale, '2-digit') : '';
}
