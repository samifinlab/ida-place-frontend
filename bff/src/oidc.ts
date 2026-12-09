import { createHash, randomBytes } from 'node:crypto';
import type { BffConfig } from './config';

/**
 * OIDC Authorization Code + PKCE avec Keycloak, CÔTÉ SERVEUR.
 *
 * Adresses : le navigateur est envoyé vers Keycloak par son adresse publique ; l'échange du code et le
 * renouvellement passent par l'adresse interne (boucle locale). Keycloak a un nom d'hôte fixe
 * (`KC_HOSTNAME`) : l'émetteur des jetons est le même quelle que soit l'adresse appelée.
 */
export const CALLBACK_PATH = '/auth/callback';
export const LOGGED_OUT_PATH = '/auth/logged-out';

export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  /** Instants d'expiration (ms epoch). */
  accessExpiresAt: number;
  refreshExpiresAt?: number;
}

export class OidcError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export function base64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function newPkce(): { verifier: string; challenge: string } {
  const verifier = base64url(randomBytes(48));
  return { verifier, challenge: base64url(createHash('sha256').update(verifier).digest()) };
}

export function randomToken(bytes = 32): string {
  return base64url(randomBytes(bytes));
}

function realmUrl(base: string, realm: string): string {
  return `${base}/realms/${encodeURIComponent(realm)}/protocol/openid-connect`;
}

export function redirectUri(config: BffConfig): string {
  return `${config.publicOrigin}${CALLBACK_PATH}`;
}

export function authorizeUrl(config: BffConfig, state: string, challenge: string): string {
  const u = new URL(`${realmUrl(config.keycloakPublicUrl, config.realm)}/auth`);
  u.searchParams.set('client_id', config.clientId);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', 'openid profile email');
  u.searchParams.set('redirect_uri', redirectUri(config));
  u.searchParams.set('state', state);
  u.searchParams.set('code_challenge', challenge);
  u.searchParams.set('code_challenge_method', 'S256');
  return u.toString();
}

export function endSessionUrl(config: BffConfig, idToken?: string): string {
  const u = new URL(`${realmUrl(config.keycloakPublicUrl, config.realm)}/logout`);
  u.searchParams.set('client_id', config.clientId);
  u.searchParams.set('post_logout_redirect_uri', `${config.publicOrigin}${LOGGED_OUT_PATH}`);
  if (idToken) u.searchParams.set('id_token_hint', idToken);
  return u.toString();
}

type Fetch = typeof fetch;

async function tokenRequest(config: BffConfig, params: Record<string, string>, fetchImpl: Fetch, clock: () => number): Promise<TokenSet> {
  const body = new URLSearchParams({ client_id: config.clientId, ...params });
  if (config.clientSecret) body.set('client_secret', config.clientSecret);
  let res: Response;
  try {
    res = await fetchImpl(`${realmUrl(config.keycloakInternalUrl, config.realm)}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new OidcError('Keycloak injoignable');
  }
  if (!res.ok) throw new OidcError(`Keycloak a refusé la demande de jeton (${res.status})`, res.status);
  const json = (await res.json()) as { access_token?: string; refresh_token?: string; id_token?: string; expires_in?: number; refresh_expires_in?: number };
  if (!json.access_token) throw new OidcError('Réponse de Keycloak sans jeton d’accès');
  const now = clock();
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    idToken: json.id_token,
    accessExpiresAt: now + (json.expires_in ?? 60) * 1000,
    // 0 = jeton de rafraîchissement sans expiration propre (session hors ligne) : borné par la session BFF.
    refreshExpiresAt: json.refresh_expires_in ? now + json.refresh_expires_in * 1000 : undefined,
  };
}

export function exchangeCode(config: BffConfig, code: string, verifier: string, fetchImpl: Fetch = fetch, clock: () => number = Date.now): Promise<TokenSet> {
  return tokenRequest(config, { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri(config) }, fetchImpl, clock);
}

export function refreshTokens(config: BffConfig, refreshToken: string, fetchImpl: Fetch = fetch, clock: () => number = Date.now): Promise<TokenSet> {
  return tokenRequest(config, { grant_type: 'refresh_token', refresh_token: refreshToken }, fetchImpl, clock);
}

/** Révocation de la session Keycloak côté serveur (déconnexion), sans bloquer en cas d'échec. */
export async function revokeSession(config: BffConfig, refreshToken: string, fetchImpl: Fetch = fetch): Promise<void> {
  const body = new URLSearchParams({ client_id: config.clientId, refresh_token: refreshToken });
  if (config.clientSecret) body.set('client_secret', config.clientSecret);
  try {
    await fetchImpl(`${realmUrl(config.keycloakInternalUrl, config.realm)}/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    // La session BFF est supprimée de toute façon ; la session Keycloak expirera d'elle-même.
  }
}
