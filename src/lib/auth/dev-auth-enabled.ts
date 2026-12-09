/**
 * Vrai quand l'authentification de développement (`x-dev-user`) doit être
 * active dans ce build :
 *  - mode dev classique (serveur `next dev`, NODE_ENV=development) ;
 *  - **build de démonstration/staging interne** derrière le drapeau explicite
 *    `NEXT_PUBLIC_DEMO_BUILD=true` — LAN de démonstration uniquement, jamais
 *    exposé à Internet (pas de Keycloak/HTTPS dans ce profil).
 *
 * Dans un build de production normale, le drapeau est absent et
 * `NODE_ENV` vaut `'production'` : la première condition est remplacée par
 * `false` à la compilation, tout le code dev est éliminé du bundle et la
 * CI (grep sur `.next/`) continue de garantir l'absence de `x-dev-user`.
 */
export const IS_DEV_AUTH_BUILD: boolean =
  (process.env.NEXT_PUBLIC_DEMO_BUILD === 'true' || process.env.NODE_ENV !== 'production') &&
  process.env.NEXT_PUBLIC_AUTH_MODE === 'dev';
