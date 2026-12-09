const DAY_MS = 24 * 60 * 60 * 1000;

/** Minuit local du jour d'un instant, exprimé en ms (jours de calendrier, insensible à l'heure). */
function localDay(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

/**
 * Jours restants (ou de retard) affichés à côté d'une échéance conventionnelle — calcul
 * d'AFFICHAGE seulement, l'échéance elle-même vient de l'API (règle d'or C.1).
 *
 * Retour client 2026-11-10 : « 16 j restants » pour un délai de 15 jours (Art. 12) juste après
 * l'opposition. L'arrondi au jour SUPÉRIEUR d'une durée en millisecondes dépassait le délai dès que
 * l'horloge du poste retardait de quelques secondes sur le serveur. Avant l'échéance : écart en jours
 * de CALENDRIER entre aujourd'hui et la date d'échéance affichée (10 nov. → 25 nov. = 15 j, 0 le jour
 * même) ; après l'échéance : jours de retard, arrondis au jour supérieur.
 */
export function daysLeft(deadlineMs: number, nowMs: number): number {
  const remainingMs = deadlineMs - nowMs;
  if (remainingMs <= 0) return Math.ceil(Math.abs(remainingMs) / DAY_MS);
  return Math.max(0, Math.round((localDay(deadlineMs) - localDay(nowMs)) / DAY_MS));
}
