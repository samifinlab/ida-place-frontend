import { formatDateTime } from '@/lib/date-format';

/**
 * Date et heure d'une cellule de tableau (client 10/12) : « 10/11/2026 · 11:00 », l'heure plus petite et plus
 * claire que la date. Heure d'Alger, comme `formatDateTime`. Valeur sans heure : la date seule.
 */
export function DateTimeCell({ value }: { value: string | number | Date | null | undefined }) {
  const text = formatDateTime(value);
  const [date, time] = text.split(' ');
  return (
    <span className="mono dt-cell">
      {date}
      {time ? (
        <>
          <span className="dt-sep" aria-hidden="true">
            {' · '}
          </span>
          <span className="dt-time">{time}</span>
        </>
      ) : null}
    </span>
  );
}
