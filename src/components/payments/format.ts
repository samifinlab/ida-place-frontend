import { formatIsoDay } from '@/lib/iso-date';

/**
 * Montant + « DA », séparateurs de la langue (même idiome que l'écran Dossiers). Modèle de liste 16/12 : espace ordinaire
 * entre les milliers (l'espace fine de `Intl` est presque invisible) et espace insécable avant « DA ».
 */
export function formatDzd(amount: number | undefined, locale: string): string {
  if (amount === undefined) return '';
  try {
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(amount).replace(/[\u202f\u00a0]/g, ' ')}\u00a0DA`;
  } catch {
    return `${amount.toLocaleString()} DA`;
  }
}

/** Jour `AAAA-MM-JJ` (déjà calculé à l'heure d'Alger par le serveur) → JJ/MM/AAAA selon la langue. */
export function formatDay(day: string | undefined, locale: string): string {
  return day ? formatIsoDay(day, locale, '2-digit') : '';
}
