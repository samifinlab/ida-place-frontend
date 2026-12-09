import { QueryClient, QueryKey } from '@tanstack/react-query';

/**
 * Retour client 2026-11-09 — « quand le dossier est réglé, tous les tableaux et rapports
 * doivent suivre » : un changement d'état de recours (ouverture, opposition, règlement,
 * rejet, forclusion, décision de commission) modifie aussi l'état du dossier (`claim.state`,
 * côté serveur), le cockpit, les statistiques, les cycles mensuel/trimestriel, le suivi et
 * l'étape affichée dans « Dossiers IDA ». Toutes ces requêtes sont relues ensemble — sans
 * attendre l'expiration du cache (15 s) ni le polling de repli.
 */
export const RECOURS_DEPENDENT_QUERIES: QueryKey[] = [['recours'], ['claims'], ['cockpit'], ['matching'], ['stats'], ['settlement'], ['monitoring'], ['commission']];

export function invalidateRecoursDependents(queryClient: QueryClient): void {
  for (const queryKey of RECOURS_DEPENDENT_QUERIES) void queryClient.invalidateQueries({ queryKey });
}
