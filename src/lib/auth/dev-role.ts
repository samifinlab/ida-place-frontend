/**
 * Sélecteur de rôle de démonstration de l'en-tête — DÉVELOPPEMENT UNIQUEMENT
 * (mode `dev`). Séparé de `dev-identity.ts` pour que l'en-tête n'importe
 * jamais l'en-tête d'identité simulée : ce module ne contient que la liste
 * des rôles et la mémorisation du choix en session du navigateur. En mode
 * Keycloak, il n'est jamais appelé (l'en-tête affiche le rôle du jeton).
 */
const DEV_ROLE_STORAGE_KEY = 'ida-place.dev-role';

/**
 * Rôles proposés (mêmes rôles que le DevAuthProvider du backend). Q3, avis expert 30/11 : TRESORIER, fusionné dans
 * « Compagnie » (mêmes privilèges que CORRESPONDANT_IDA), n'est plus proposé — il afficherait un second « Compagnie ».
 */
export const DEV_ROLES = ['OPERATEUR_PLACE', 'ADMIN_UAR', 'MEMBRE_COMMISSION', 'AUDITEUR_CSA', 'CORRESPONDANT_IDA', 'AGENCE'] as const;

/** Rôles de compagnie (DevAuthProvider accepte `ROLE:COMPAGNIE` pour ceux-ci uniquement). */
export const DEV_COMPANY_SCOPED_ROLES: readonly string[] = ['CORRESPONDANT_IDA', 'AGENCE', 'TRESORIER'];

/**
 * Retour client 24/11 — agence de démonstration jouée par le rôle `AGENCE` (toujours rattaché à une
 * agence) : une agence du jeu de données de démo du backend (`adherents.memory-seed.ts`) par compagnie.
 */
export const DEV_AGENCIES: Readonly<Record<string, string>> = { CAAT: 'AG-31-01', SAA: 'AG-19-01' };

/**
 * Compagnies jouables en démonstration — les deux parties d'un recours
 * (créancier CAAT, débiteur SAA du jeu de données de démo), pour qu'un
 * humain puisse tester au clic « opposer » (réservé au débiteur) ET
 * « contester » (réservé au créancier) sans script : il suffit de changer de
 * compagnie dans l'en-tête, jamais les deux à la fois sur le même recours.
 */
export const DEV_COMPANIES = ['CAAT', 'SAA'] as const;
const DEFAULT_DEV_COMPANY = 'CAAT';

function isValidToken(value: string): boolean {
  const [role, company] = value.split(':');
  if (!(DEV_ROLES as readonly string[]).includes(role)) return false;
  if (company === undefined) return true;
  return DEV_COMPANY_SCOPED_ROLES.includes(role) && (DEV_COMPANIES as readonly string[]).includes(company);
}

/** Rôle choisi dans l'en-tête pour cette session du navigateur (« ROLE » ou « ROLE:COMPAGNIE »), s'il y en a un. */
export function chosenDevRole(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const chosen = window.sessionStorage.getItem(DEV_ROLE_STORAGE_KEY);
    return chosen && isValidToken(chosen) ? chosen : undefined;
  } catch {
    return undefined;
  }
}

/** Rôle seul, sans la compagnie (pour le sélecteur de rôle de l'en-tête). */
export function chosenDevRoleOnly(): string | undefined {
  return chosenDevRole()?.split(':')[0];
}

/** Compagnie choisie pour un rôle de compagnie (CAAT par défaut, jamais pour un rôle de place). */
export function chosenDevCompany(): string {
  const [role, company] = (chosenDevRole() ?? '').split(':');
  return DEV_COMPANY_SCOPED_ROLES.includes(role) && company ? company : DEFAULT_DEV_COMPANY;
}

/** Mémorise le rôle de démonstration choisi (« ROLE » ou « ROLE:COMPAGNIE », session du navigateur uniquement). */
export function setDevRole(role: string): void {
  if (!isValidToken(role)) return;
  try {
    window.sessionStorage.setItem(DEV_ROLE_STORAGE_KEY, role);
  } catch {
    // stockage indisponible : le changement ne survivra pas au rechargement.
  }
}

/** Oublie le rôle de démonstration choisi (retour au rôle configuré par `NEXT_PUBLIC_DEV_USER`). */
export function clearDevRole(): void {
  try {
    window.sessionStorage.removeItem(DEV_ROLE_STORAGE_KEY);
  } catch {
    // stockage indisponible : rien à oublier.
  }
}
