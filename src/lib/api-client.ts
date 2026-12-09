import { ApiError, ApiErrorBody } from './api-error';
import { DEV_USER_HEADER, devUser } from './auth/dev-identity';
import { BFF_HEADER, isBffAuthBuild } from './auth/bff';
import { getAccessToken, notifyUnauthorized } from './auth/session';

/**
 * Fonction dupliquée volontairement dans chaque fichier qui en a besoin
 * (voir `auth-context.tsx`, `realtime.ts`) plutôt qu'importée d'un module
 * partagé :
 *  - DANS LE MÊME FICHIER que la branche qu'elle garde, elle est fiablement
 *    éliminée par le bundler de production (Turbopack) — un appel à une
 *    fonction exportée d'un AUTRE module laisse ce module importé (et ses
 *    chaînes, dont `x-dev-user`) dans le bundle même quand la branche est
 *    morte. Vérifié par la CI (grep sur `.next/`).
 *  - Une FONCTION (plutôt qu'une constante figée à l'import du module) est
 *    nécessaire pour que les tests (`vi.stubEnv`, qui change `process.env`
 *    après le premier import du module) voient bien la valeur courante à
 *    chaque appel, comme en runtime réel.
 */
function isDevAuthBuild(): boolean {
  return (process.env.NEXT_PUBLIC_DEMO_BUILD === 'true' || process.env.NODE_ENV !== 'production') && process.env.NEXT_PUBLIC_AUTH_MODE === 'dev';
}

/**
 * Client HTTP typé — unique point de contact avec l'API back-end
 * (C.4 : "le front consomme l'API REST versionnée"). Pointe vers
 * `NEXT_PUBLIC_API_URL` + préfixe `/api/v1`.
 *
 * Authentification (SEC-01) :
 * - mode `keycloak` (seul mode possible dans un build de production) :
 *   `Authorization: Bearer <jeton d'accès Keycloak>`, jeton lu en mémoire
 *   via `auth/session.ts` ; un 401 déclenche la reconnexion ;
 * - mode `dev` (développement local uniquement) : en-tête `x-dev-user`
 *   lu par le DevAuthProvider du backend. Ce code est retiré du bundle de
 *   production (condition remplacée par `false` au build).
 */
export const API_BASE_URL = resolveApiBaseUrl();
const API_PREFIX = '/api/v1';

/**
 * SEC-40 : aucun repli `http://` en production — le build de production
 * échoue déjà sans `NEXT_PUBLIC_API_URL` en https (voir `config/build-env.ts`) ;
 * le repli local n'existe qu'en développement.
 */
function resolveApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL;
  if (configured) return configured.replace(/\/$/, '');
  if (process.env.NODE_ENV !== 'production') return 'http://localhost:3001';
  // Demo LAN : pas d'URL absolue, les requêtes passent par le proxy same-origin.
  return '';
}

export type QueryParams = Record<string, string | number | undefined>;

/**
 * Chemin d'API dont chaque segment interpolé est encodé (SEC-50) :
 * apiPath`/recours/${id}/transition` — un identifiant renvoyé par l'API
 * contenant `/`, `?`, `#` ou `..` ne peut pas détourner la requête vers une
 * autre route.
 */
export function apiPath(strings: TemplateStringsArray, ...values: (string | number)[]): string {
  return strings.reduce((acc, part, i) => acc + part + (i < values.length ? encodeURIComponent(String(values[i])) : ''), '');
}

function buildUrl(path: string, query?: QueryParams): string {
  const fullPath = `${API_BASE_URL}${API_PREFIX}${path}`;
  // Same-origin proxy (demo LAN) : URL relative, pas de domaine.
  if (!API_BASE_URL) {
    if (!query) return fullPath;
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== '') params.set(k, String(v));
    }
    const qs = params.toString();
    return qs ? `${fullPath}?${qs}` : fullPath;
  }
  const url = new URL(fullPath);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    }
  }
  return url.toString();
}

/** En-têtes d'authentification de la requête (voir doc du module). */
export async function authHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...extra };
  if (isDevAuthBuild()) {
    headers[DEV_USER_HEADER] = devUser();
    return headers;
  }
  // Mode « bff » : aucun jeton dans le navigateur — le cookie de session (same-origin) suffit, le BFF ajoute le
  // jeton. L'en-tête `x-ida-bff` est exigé par le BFF sur les requêtes modifiantes (protection CSRF).
  if (isBffAuthBuild()) {
    headers[BFF_HEADER] = '1';
    return headers;
  }
  const token = await getAccessToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function handle<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let body: ApiErrorBody = { code: 'UNKNOWN', message: `Erreur HTTP ${res.status}` };
    try {
      body = await res.json();
    } catch {
      // réponse non JSON (ex: erreur réseau du proxy) — on garde le message par défaut.
    }
    // Session expirée ou jeton refusé : reconnexion Keycloak (sans effet en mode dev).
    if (res.status === 401) notifyUnauthorized();
    throw new ApiError(res.status, body);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

interface RequestOptions {
  query?: QueryParams;
  json?: unknown;
  form?: FormData;
}

async function request<T>(method: string, path: string, { query, json, form }: RequestOptions = {}): Promise<T> {
  // multipart : pas de `Content-Type` manuel, le navigateur fixe le boundary lui-même.
  const headers = await authHeaders(json !== undefined ? { 'Content-Type': 'application/json' } : undefined);
  let res: Response;
  try {
    res = await fetch(buildUrl(path, query), {
      method,
      headers,
      body: form ?? (json !== undefined ? JSON.stringify(json) : undefined),
      cache: 'no-store',
    });
  } catch {
    // Panne réseau, CORS, DNS… : message générique, jamais le détail technique (SEC-50).
    throw new ApiError(0, { code: 'NETWORK', message: '' });
  }
  return handle<T>(res);
}

export function apiGet<T>(path: string, query?: QueryParams): Promise<T> {
  return request<T>('GET', path, { query });
}

/** `query` : paramètres d'URL (ex. `?company=` d'un rôle de place qui agit pour une compagnie). */
export function apiPost<T>(path: string, body?: unknown, query?: QueryParams): Promise<T> {
  return request<T>('POST', path, { json: body, query });
}

export function apiPut<T>(path: string, body?: unknown): Promise<T> {
  return request<T>('PUT', path, { json: body });
}

export function apiPatch<T>(path: string, body?: unknown): Promise<T> {
  return request<T>('PATCH', path, { json: body });
}

export function apiDelete<T>(path: string): Promise<T> {
  return request<T>('DELETE', path);
}

/** POST multipart/form-data (ex: `POST /claims/import?company=XXXX`, champ `file`). */
export function apiPostForm<T>(path: string, form: FormData, query?: QueryParams): Promise<T> {
  return request<T>('POST', path, { form, query });
}

/**
 * Téléchargement authentifié d'un fichier (ex. `GET /documents/:id/download`,
 * SEC-10) : la route exige le jeton, un simple lien `<a href>` ne le porterait
 * pas. Renvoie le contenu en `Blob` ; les erreurs suivent le même traitement
 * que les appels JSON (`ApiError`, messages génériques).
 */
export async function apiGetBlob(path: string, query?: QueryParams): Promise<Blob> {
  const headers = await authHeaders();
  let res: Response;
  try {
    res = await fetch(buildUrl(path, query), { method: 'GET', headers, cache: 'no-store' });
  } catch {
    throw new ApiError(0, { code: 'NETWORK', message: '' });
  }
  if (!res.ok) return handle<Blob>(res);
  return res.blob();
}

/**
 * POST vers une route PUBLIQUE de l'API (ex. `POST /contact`, formulaire de la page d'accueil) : aucun jeton,
 * aucun cookie, et un 401 ne déclenche JAMAIS la reconnexion (le visiteur n'a pas de session). En mode « bff »,
 * l'en-tête `x-ida-bff` reste exigé par le BFF sur les requêtes modifiantes (protection CSRF).
 * Renvoie la réponse brute : l'appelant interprète lui-même les statuts. Panne réseau = `ApiError` 0.
 */
export async function apiPostPublic(path: string, body: unknown): Promise<Response> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (isBffAuthBuild()) headers[BFF_HEADER] = '1';
  try {
    return await fetch(buildUrl(path), { method: 'POST', headers, body: JSON.stringify(body), credentials: 'omit', cache: 'no-store' });
  } catch {
    throw new ApiError(0, { code: 'NETWORK', message: '' });
  }
}
