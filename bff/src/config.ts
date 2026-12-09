/**
 * Configuration du BFF (Backend for Frontend) d'IDA Place — lue une fois au démarrage, depuis l'environnement.
 *
 * Le BFF est le SEUL point d'entrée des appels du navigateur vers l'API : il garde les jetons Keycloak côté
 * serveur (le navigateur ne reçoit qu'un cookie de session opaque, httpOnly) et les ajoute à chaque appel
 * relayé vers l'API NestJS, y compris le WebSocket temps réel.
 */
export interface BffConfig {
  /** Port et adresse d'écoute (production : 127.0.0.1, derrière Nginx). */
  port: number;
  listenHost: string;
  /** Origine publique de l'application, ex. `https://197.140.40.138` (adresses de retour, contrôle d'origine). */
  publicOrigin: string;
  /** API NestJS interne, ex. `http://127.0.0.1:3001`. */
  apiUpstream: string;
  /** Keycloak vu du navigateur (page de connexion), ex. `https://197.140.40.138/auth`. */
  keycloakPublicUrl: string;
  /** Keycloak vu du serveur (échange de code, renouvellement), ex. `http://127.0.0.1:8080/auth`. */
  keycloakInternalUrl: string;
  realm: string;
  clientId: string;
  /** Secret du client s'il est confidentiel (facultatif : le client `ida-place-web` est public, PKCE obligatoire). */
  clientSecret?: string;
  /** Clé HMAC qui signe le cookie de session (32 caractères au moins en production). */
  cookieSecret: string;
  /** Cookie `Secure` (vrai dès que l'origine publique est en https). */
  cookieSecure: boolean;
  /** Durée maximale d'une session BFF (la session Keycloak peut l'écourter). */
  sessionMaxSeconds: number;
  /** Requêtes par minute et par session vers l'API (au-delà : 429). */
  rateLimitPerMinute: number;
  /** Développement uniquement : les autres chemins sont relayés vers le frontend Next.js (en production, Nginx s'en charge). */
  pagesUpstream?: string;
  /** Nombre maximal de sessions simultanées en mémoire (protection mémoire). */
  maxSessions: number;
}

export class ConfigError extends Error {}

function required(env: NodeJS.ProcessEnv, key: string, errors: string[]): string {
  const v = env[key]?.trim();
  if (!v) errors.push(`${key} est obligatoire.`);
  return v ?? '';
}

function trimSlash(v: string): string {
  return v.replace(/\/+$/, '');
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): BffConfig {
  const errors: string[] = [];
  const production = env.NODE_ENV === 'production';
  const publicOrigin = trimSlash(required(env, 'BFF_PUBLIC_ORIGIN', errors));
  const cookieSecret = env.BFF_COOKIE_SECRET?.trim() ?? '';
  if (cookieSecret.length < 32) errors.push('BFF_COOKIE_SECRET doit contenir au moins 32 caractères.');
  if (production && !publicOrigin.startsWith('https://')) errors.push('BFF_PUBLIC_ORIGIN doit être en https:// en production.');
  const config: BffConfig = {
    port: Number(env.BFF_PORT ?? 4010),
    listenHost: env.BFF_LISTEN_HOST?.trim() || '127.0.0.1',
    publicOrigin,
    apiUpstream: trimSlash(env.BFF_API_UPSTREAM?.trim() || 'http://127.0.0.1:3001'),
    keycloakPublicUrl: trimSlash(required(env, 'BFF_KEYCLOAK_PUBLIC_URL', errors)),
    keycloakInternalUrl: trimSlash(env.BFF_KEYCLOAK_INTERNAL_URL?.trim() || env.BFF_KEYCLOAK_PUBLIC_URL?.trim() || ''),
    realm: required(env, 'BFF_KEYCLOAK_REALM', errors),
    clientId: required(env, 'BFF_KEYCLOAK_CLIENT_ID', errors),
    clientSecret: env.BFF_KEYCLOAK_CLIENT_SECRET?.trim() || undefined,
    cookieSecret,
    cookieSecure: publicOrigin.startsWith('https://'),
    sessionMaxSeconds: Number(env.BFF_SESSION_MAX_SECONDS ?? 10 * 3600),
    rateLimitPerMinute: Number(env.BFF_RATE_LIMIT_PER_MINUTE ?? 600),
    pagesUpstream: production ? undefined : env.BFF_PAGES_UPSTREAM?.trim() || undefined,
    maxSessions: Number(env.BFF_MAX_SESSIONS ?? 5000),
  };
  if (errors.length) throw new ConfigError(`Configuration du BFF invalide :\n- ${errors.join('\n- ')}`);
  return config;
}
