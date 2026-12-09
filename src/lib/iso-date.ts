import { formatDate } from './date-format';

/**
 * Affichage d'une date calendaire ISO `AAAA-MM-JJ` (férié, période IRSAM…).
 * Retour client 28/11 : un seul format à l'écran, JJ/MM/AAAA (voir `date-format.ts`) ; les
 * paramètres `locale` et `month` sont conservés pour la compatibilité des appels existants.
 */
export function formatIsoDay(iso: string, _locale?: string, _month?: 'long' | 'short' | '2-digit'): string {
  return formatDate(iso.slice(0, 10));
}

/** Année civile courante, en UTC (même référentiel que les dates ISO ci-dessus). */
export function currentUtcYear(): number {
  return new Date().getUTCFullYear();
}
