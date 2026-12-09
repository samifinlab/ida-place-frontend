/**
 * Retour client 28/11 (« wording ») : un seul format de date à l'écran, JJ/MM/AAAA (et
 * « JJ/MM/AAAA HH:mm » quand l'heure compte), quelle que soit la langue (FR, AR, EN).
 *
 * - Date calendaire ISO `AAAA-MM-JJ` (échéance, date d'accident, férié…) : lue telle quelle,
 *   sans conversion de fuseau (`new Date('2026-03-20')` est minuit UTC : un navigateur à l'ouest
 *   de Greenwich afficherait la veille).
 * - Horodatage complet (`2026-11-17T13:37:00Z`) : affiché à l'heure d'Alger (fuseau de la place),
 *   identique côté serveur et côté navigateur (pas d'écart d'hydratation).
 *
 * Valeur absente ou illisible : chaîne vide (la case reste vide), ou la valeur brute si elle n'est
 * pas une date reconnaissable.
 */

export const PLACE_TIME_ZONE = 'Africa/Algiers';

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

const partsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: PLACE_TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

interface DateParts {
  day: string;
  month: string;
  year: string;
  hour?: string;
  minute?: string;
}

function toParts(value: string | number | Date | null | undefined): DateParts | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    const only = DATE_ONLY.exec(value.trim());
    if (only) return { year: only[1], month: only[2], day: only[3] };
  }
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const p: Record<string, string> = {};
  for (const part of partsFormatter.formatToParts(d)) p[part.type] = part.value;
  return { day: p.day, month: p.month, year: p.year, hour: p.hour, minute: p.minute };
}

/** `JJ/MM/AAAA` — date seule. */
export function formatDate(value: string | number | Date | null | undefined): string {
  const p = toParts(value);
  if (!p) return typeof value === 'string' ? value : '';
  return `${p.day}/${p.month}/${p.year}`;
}

/** `JJ/MM/AAAA HH:mm` — horodatage (heure d'Alger) ; une date seule s'affiche sans heure. */
export function formatDateTime(value: string | number | Date | null | undefined): string {
  const p = toParts(value);
  if (!p) return typeof value === 'string' ? value : '';
  const date = `${p.day}/${p.month}/${p.year}`;
  return p.hour !== undefined && p.minute !== undefined ? `${date} ${p.hour}:${p.minute}` : date;
}

/**
 * Clé de JOUR `AAAA-MM-JJ` à l'heure d'Alger (regroupement des messages d'un fil par jour) : un message
 * de 00:30 heure d'Alger (23:30 UTC la veille) appartient bien au jour d'Alger. Valeur illisible : telle quelle.
 */
export function placeDayKey(value: string | number | Date): string {
  const p = toParts(value);
  if (!p) return String(value);
  return `${p.year}-${p.month}-${p.day}`;
}

/** `HH:mm` — heure seule (heure d'Alger). */
export function formatTime(value: string | number | Date | null | undefined): string {
  const p = toParts(value);
  if (!p || p.hour === undefined) return '';
  return `${p.hour}:${p.minute}`;
}
