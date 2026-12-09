/**
 * Retour client 24/11 (convention IDA : confrontation par les agences) — liens vers les dossiers d'une
 * agence depuis « Mes agences » : `GET /claims?agency=CODE`, ou `agency=NONE` pour les dossiers sans
 * agence (antérieurs à la gestion par agence).
 */
export const NO_AGENCY = 'NONE';

/** Lien vers la liste des dossiers d'une agence (`/dossiers?agency=`), avec la compagnie pour un rôle de place. */
export function agencyDossiersHref(agency: string, company?: string): string {
  const p = new URLSearchParams();
  if (company) p.set('company', company);
  p.set('agency', agency);
  return `/dossiers?${p.toString()}`;
}

/**
 * Retour client 29/11 (vidéo « Mes agences ») : fiche d'une agence (`/agences/[code]`), avec la compagnie
 * pour un rôle de place (`?company=`, exigé par `GET /stats/agencies/:code`).
 */
export function agencyFicheHref(agency: string, company?: string): string {
  const path = `/agences/${encodeURIComponent(agency)}`;
  return company ? `${path}?${new URLSearchParams({ company }).toString()}` : path;
}
