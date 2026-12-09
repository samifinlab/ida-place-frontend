import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatTime, placeDayKey } from './date-format';

describe('date-format (retour wording 28/11 : JJ/MM/AAAA partout)', () => {
  it('affiche une date calendaire ISO sans décalage de fuseau', () => {
    expect(formatDate('2026-11-17')).toBe('17/11/2026');
    expect(formatDate('2026-12-05')).toBe('05/12/2026');
  });

  it('affiche un horodatage à la date d’Alger', () => {
    // 23:30 UTC = 00:30 à Alger (UTC+1) le lendemain.
    expect(formatDate('2026-11-16T23:30:00Z')).toBe('17/11/2026');
    expect(formatDateTime('2026-11-17T13:37:00Z')).toBe('17/11/2026 14:37');
    expect(formatTime('2026-11-17T13:37:00Z')).toBe('14:37');
  });

  it('une date seule reste sans heure, une valeur absente donne une case vide', () => {
    expect(formatDateTime('2026-11-17')).toBe('17/11/2026');
    expect(formatDate(undefined)).toBe('');
    expect(formatDate(null)).toBe('');
    expect(formatDate('')).toBe('');
  });

  it('accepte un objet Date et ne produit jamais le format AAAA-MM-JJ', () => {
    expect(formatDate(new Date(Date.UTC(2026, 10, 17, 10, 0)))).toBe('17/11/2026');
    expect(formatDate('2026-11-17')).not.toMatch(/^\d{4}-/);
  });

  it('placeDayKey : jour à l’heure d’Alger (regroupement des fils d’échanges)', () => {
    expect(placeDayKey('2026-11-12T23:30:00.000Z')).toBe('2026-11-13');
    expect(placeDayKey('2026-11-13T08:00:00.000Z')).toBe('2026-11-13');
    expect(placeDayKey('2026-11-13')).toBe('2026-11-13');
  });
});
