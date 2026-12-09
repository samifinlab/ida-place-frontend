/**
 * Cible d'une alerte du cockpit (retour client, feedback 7) : sa fiche quand l'identifiant le
 * permet — `recours-<id>` → `/exchanges/<id>`, `commission-<id>` → `/commission/<id>` (voir
 * CockpitController) — sinon le registre des recours.
 */
export function alertHref(alertId: string): string {
  const m = /^(recours|commission)-(.+)$/.exec(alertId);
  if (!m) return '/exchanges';
  return m[1] === 'recours' ? `/exchanges/${encodeURIComponent(m[2])}` : `/commission/${encodeURIComponent(m[2])}`;
}
