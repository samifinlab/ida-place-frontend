import { TranslationKey } from '@/i18n/translations';

/*
 * Q3, avis expert 30/11 (validé par le client) — rôles PRÉDÉFINIS : cinq rôles métier présentés, portés par les
 * codes internes des jetons (inchangés). Admin = Opérateur de place (OPERATEUR_PLACE) ou Admin FinLab (ADMIN_UAR, tenu par le GIE FinLab, commit 21/10) ;
 * Compagnie = CORRESPONDANT_IDA (TRESORIER, fusionné, n'est plus proposé) ; Agence ; Commission ; Supervision.
 * Les privilèges de chaque rôle sont fixés par la plateforme : plus de matrice ni de dérogation individuelle.
 * Profils prédéfinis, client 30/11 : quatre profils proposés à la création (Admin FinLab, Compagnie, Agence, Commission
 * UAR), lus sur `GET /admin/users/profiles` ; Opérateur de place et Supervision ne sont plus proposés, mais leurs comptes
 * existants gardent leur libellé.
 */

/** Rôle dont chaque compte porte sa compagnie d'origine (Q3b, déport), ou l'UAR — par défaut (profils prédéfinis, client 30/11). */
export const COMMISSION_ROLE = 'MEMBRE_COMMISSION';
export const UAR_REPRESENTATION = 'UAR';

/** Libellé humain d'un rôle (`ROLES`, back `roles-privileges.ts`) — clé `params.role.<ROLE>` (B.7). Repli sur la clé brute si aucune traduction n'existe (ne jamais fabriquer de libellé). */
export function roleLabel(t: (k: TranslationKey) => string, role: string): string {
  const key = `params.role.${role}` as TranslationKey;
  const label = t(key);
  return label === key ? role : label;
}

/** Q3, avis expert 30/11 : phrase courte, en lecture seule, de ce que permet le rôle (`params.roleDesc.<ROLE>`) ; vide si inconnue. */
export function roleDescription(t: (k: TranslationKey) => string, role: string): string {
  const key = `params.roleDesc.${role}` as TranslationKey;
  const text = t(key);
  return text === key ? '' : text;
}
