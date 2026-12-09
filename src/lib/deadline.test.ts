import { describe, expect, it } from 'vitest';
import { daysLeft } from './deadline';

const DAY = 86_400_000;

describe('daysLeft — jours restants affichés à côté d’une échéance', () => {
  // Retour client 2026-11-10 : opposition le 10 nov. 10:38, délai Art. 12 de 15 jours → « 15 j », jamais « 16 j ».
  it('juste après l’acte, affiche exactement le délai, même si l’horloge du poste retarde sur le serveur', () => {
    const raisedAt = new Date(2026, 10, 10, 10, 38).getTime();
    const deadline = raisedAt + 15 * DAY;
    expect(daysLeft(deadline, raisedAt)).toBe(15);
    expect(daysLeft(deadline, raisedAt - 5_000)).toBe(15); // poste en retard de 5 s
    expect(daysLeft(deadline, raisedAt + 60_000)).toBe(15);
  });

  it('décompte en jours de calendrier jusqu’à la date d’échéance affichée', () => {
    const deadline = new Date(2026, 10, 25, 10, 38).getTime();
    expect(daysLeft(deadline, new Date(2026, 10, 24, 23, 0).getTime())).toBe(1);
    expect(daysLeft(deadline, new Date(2026, 10, 25, 8, 0).getTime())).toBe(0); // le jour même, avant l'heure
  });

  it('après l’échéance : jours de retard, arrondis au jour supérieur', () => {
    const deadline = new Date(2026, 10, 25, 10, 38).getTime();
    expect(daysLeft(deadline, deadline + 1_000)).toBe(1);
    expect(daysLeft(deadline, deadline + 2 * DAY + 1_000)).toBe(3);
  });
});
