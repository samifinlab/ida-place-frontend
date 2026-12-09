/**
 * Mode d'authentification « bff » (2026-11-12) : la connexion Keycloak est menée par le BFF (`bff/`), qui
 * garde les jetons côté serveur. Le navigateur ne voit qu'un cookie de session httpOnly (illisible en
 * JavaScript) ; chaque appel à `/api` et le WebSocket temps réel passent par le BFF, qui y ajoute le jeton.
 */
export const BFF_HEADER = 'x-ida-bff';

export function isBffAuthBuild(): boolean {
  return process.env.NEXT_PUBLIC_AUTH_MODE === 'bff';
}

/** Adresse de connexion du BFF, avec la page où revenir (chemin interne). */
export function bffLoginUrl(returnTo: string): string {
  return `/bff/login?returnTo=${encodeURIComponent(returnTo)}`;
}

/** Navigation pleine page (isolée pour les tests). */
export function navigateTo(url: string): void {
  window.location.assign(url);
}

/**
 * Session ouverte côté BFF ? Le BFF répond 200 `{ authenticated: true|false }` — pas de 401 pour un visiteur
 * non connecté (aucune erreur dans la console). Un 401 reste compris (BFF antérieur). Panne = erreur.
 */
export async function fetchBffSession(): Promise<boolean> {
  const res = await fetch('/bff/session', { credentials: 'same-origin', cache: 'no-store' });
  if (res.status === 401) return false;
  if (!res.ok) throw new Error(`BFF ${res.status}`);
  const body = (await res.json().catch(() => ({}))) as { authenticated?: unknown };
  return body.authenticated === true;
}

/** Ferme la session BFF ; renvoie l'adresse de déconnexion Keycloak à ouvrir. */
export async function bffLogout(): Promise<string> {
  const res = await fetch('/bff/logout', { method: 'POST', credentials: 'same-origin', headers: { [BFF_HEADER]: '1' } });
  if (!res.ok) throw new Error(`BFF ${res.status}`);
  const body = (await res.json()) as { logoutUrl?: string };
  return body.logoutUrl ?? '/';
}
