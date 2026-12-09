/**
 * Page d'accueil publique (retour client 2026-11-11, modèle D du canevas).
 *
 * - `/accueil` : toujours la page d'accueil, avec ou sans session.
 * - `/` : la page d'accueil pour un visiteur sans session (au lieu de la
 *   redirection immédiate vers Keycloak) ; avec une session, `/` continue de
 *   rediriger vers l'accueil du rôle (`homePath`, `src/app/page.tsx`).
 *
 * La page ne fait aucun appel API : elle est rendue par `AuthProvider` à la
 * place de l'application, hors de la coque (comme l'écran de connexion).
 */
export const LANDING_PATH = '/accueil';

export function isLandingPath(path: string): boolean {
  return path === '/' || path === LANDING_PATH;
}
