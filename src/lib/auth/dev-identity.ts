/**
 * ⚠️ DÉVELOPPEMENT UNIQUEMENT — identité simulée envoyée au DevAuthProvider
 * du backend (`AUTH_PROVIDER=dev`, refusé par le backend en production).
 *
 * Ce module n'est référencé QUE dans des branches gardées par
 * `process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_AUTH_MODE === 'dev'`,
 * condition que Next.js remplace par `false` dans un build de production :
 * le code et ses chaînes (`x-dev-user`, rôle par défaut) disparaissent du
 * bundle (vérifié par la CI : grep sur `.next/`).
 */
import { chosenDevRole, DEV_AGENCIES } from './dev-role';

export const DEV_USER_HEADER = 'x-dev-user';

/**
 * Rôle simulé : celui choisi dans l'en-tête (session du navigateur), sinon
 * `NEXT_PUBLIC_DEV_USER` (nom de rôle ou JSON DevUserPayload), sinon
 * opérateur de place.
 */
export function devUser(): string {
  const chosen = chosenDevRole();
  if (chosen) return agencyPayload(chosen) ?? chosen;
  return process.env.NEXT_PUBLIC_DEV_USER || 'OPERATEUR_PLACE';
}

/**
 * Retour client 24/11 — le rôle `AGENCE` est toujours rattaché à une agence : « AGENCE:SAA » est envoyé
 * comme identité complète (JSON `DevUserPayload`, accepté par le DevAuthProvider) avec l'agence de
 * démonstration de la compagnie (`DEV_AGENCIES`).
 */
function agencyPayload(token: string): string | undefined {
  const [role, company] = token.split(':');
  if (role !== 'AGENCE' || !company) return undefined;
  const agencyCode = DEV_AGENCIES[company];
  return JSON.stringify({
    id: `dev-agence-${company.toLowerCase()}`,
    name: `Agence (dev, ${company}${agencyCode ? ` ${agencyCode}` : ''})`,
    email: 'agence@compagnie.dz',
    role,
    companyId: company,
    ...(agencyCode ? { agencyCode } : {}),
  });
}
