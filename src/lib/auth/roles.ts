/**
 * Rôles « compagnie » (B.7, back `roles-privileges.ts`) : l'utilisateur agit
 * pour UNE compagnie adhérente, portée par le jeton (claim `company_id`,
 * renvoyée par `GET /me` dans `company`). Les autres rôles sont des rôles
 * « place » (opérateur, UAR, commission, auditeur).
 *
 * Sert uniquement à l'AFFICHAGE (SEC-38) : ne proposer à un rôle compagnie
 * que sa propre compagnie. Le backend reste seul juge des autorisations.
 */
export const COMPANY_ROLES = ['CORRESPONDANT_IDA', 'TRESORIER', 'AGENCE'] as const;

/**
 * Retour client 24/11 (convention IDA) : la confrontation entre assureurs se fait par leurs AGENCES.
 * Rôle livré `AGENCE` : rôle de compagnie toujours rattaché à UNE agence (`GET /me` → `agency`) ; il fait
 * le travail opérationnel (import/saisie, confrontation, recours, échanges). Le correspondant IDA devient
 * un rôle de supervision (création des comptes de ses agences, statistiques par agence).
 */
export const AGENCY_ROLE = 'AGENCE';

/** Q3, avis expert 30/11 : rôles prédéfinis seulement (plus de rôle créé). */
export function isCompanyRole(role: string | undefined): boolean {
  return !!role && (COMPANY_ROLES as readonly string[]).includes(role);
}

/**
 * Compte limité à son agence : rôle `AGENCE`, ou tout compte de compagnie rattaché à une agence
 * (`agency` renvoyé par `GET /me`). Le backend filtre déjà ses dossiers ; sert à l'AFFICHAGE seulement
 * (pas de filtre par agence, pas d'écran « Mes agences »).
 */
export function isAgencyScoped(me: { role?: string; agency?: string } | undefined): boolean {
  return !!me && (me.role === AGENCY_ROLE || !!me.agency);
}
