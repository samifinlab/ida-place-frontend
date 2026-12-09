import http, { IncomingMessage, OutgoingHttpHeaders, ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import type { BffConfig } from './config';
import { authorizeUrl, CALLBACK_PATH, endSessionUrl, exchangeCode, LOGGED_OUT_PATH, newPkce, OidcError, randomToken, refreshTokens, TokenSet } from './oidc';
import { RateLimiter, Session, SESSION_COOKIE, SessionStore } from './sessions';

/**
 * Serveur du BFF IDA Place.
 *
 * Routes (derrière Nginx, même origine que les pages) :
 *  - `GET  /bff/login?returnTo=/chemin`  → redirection vers Keycloak (PKCE, `state` lié au navigateur par cookie)
 *  - `GET  /auth/callback`               → échange du code côté serveur, ouverture de la session, retour à la page
 *  - `GET  /bff/session`                 → 200 `{ authenticated: true|false }` (jamais 401 : un visiteur
 *                                          non connecté n'est pas une erreur, rien en console)
 *  - `POST /bff/logout`                  → ferme la session ; renvoie l'adresse de déconnexion Keycloak
 *  - `GET  /auth/logged-out`             → après la déconnexion Keycloak : retour direct à la connexion
 *  - `/api/*`, `/socket.io/*` (HTTP et WebSocket) → relais vers l'API avec `Authorization: Bearer <jeton>`
 *
 * Garanties :
 *  - le navigateur ne voit jamais de jeton ; les en-têtes `Authorization`, `Cookie` et `x-dev-user` qu'il
 *    envoie ne sont jamais relayés ;
 *  - requêtes modifiantes (`POST`, `PUT`, `PATCH`, `DELETE`) : en-tête `x-ida-bff: 1` obligatoire et origine
 *    identique à l'origine publique (protection CSRF — un site tiers ne peut ni poser l'en-tête ni lire la
 *    réponse) ; WebSocket : origine identique obligatoire ;
 *  - jeton renouvelé côté serveur 30 s avant expiration (un seul renouvellement à la fois par session) ;
 *  - limitation de débit par session ; une ligne de journal JSON par requête, sans jeton ni paramètre de requête.
 */

const CSRF_HEADER = 'x-ida-bff';
const LOGIN_COOKIE = 'ida_bff_login';
const REFRESH_MARGIN_MS = 30_000;
const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** En-têtes jamais relayés vers l'API (identité imposée par la session, saut par saut). */
const STRIPPED_REQUEST_HEADERS = new Set([
  'authorization',
  'cookie',
  'x-dev-user',
  'connection',
  'keep-alive',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'upgrade',
  'host',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  CSRF_HEADER,
]);
const STRIPPED_RESPONSE_HEADERS = new Set(['connection', 'keep-alive', 'transfer-encoding', 'set-cookie']);

export interface BffDeps {
  fetchImpl?: typeof fetch;
  now?: () => number;
  log?: (line: Record<string, unknown>) => void;
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const k = part.slice(0, i).trim();
    if (!(k in out)) out[k] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

/** Destination après connexion : chemin interne uniquement (jamais d'URL absolue ni de page d'authentification). */
export function safeReturnTo(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/';
  if (value.startsWith('/auth/') || value.startsWith('/bff/')) return '/';
  return value;
}

export function createBff(config: BffConfig, deps: BffDeps = {}) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((line) => process.stdout.write(`${JSON.stringify(line)}\n`));
  const store = new SessionStore(config.cookieSecret, config.maxSessions, config.sessionMaxSeconds * 1000, now);
  const limiter = new RateLimiter(config.rateLimitPerMinute, now);
  const api = new URL(config.apiUpstream);
  const pages = config.pagesUpstream ? new URL(config.pagesUpstream) : undefined;

  const cookie = (name: string, value: string, maxAgeSeconds: number, path = '/') =>
    `${name}=${encodeURIComponent(value)}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${config.cookieSecure ? '; Secure' : ''}`;

  function sessionOf(req: IncomingMessage): Session | null {
    return store.get(store.verify(parseCookies(req.headers.cookie)[SESSION_COOKIE]));
  }

  /** Jeton d'accès valide pour au moins 30 s, renouvelé si besoin ; `null` = session terminée (supprimée). */
  async function freshToken(session: Session): Promise<string | null> {
    if (session.tokens.accessExpiresAt - now() > REFRESH_MARGIN_MS) return session.tokens.accessToken;
    if (!session.tokens.refreshToken) {
      store.delete(session.id);
      return null;
    }
    session.refreshing ??= refreshTokens(config, session.tokens.refreshToken, fetchImpl, now)
      .then((t: TokenSet) => {
        session.tokens = { ...t, idToken: t.idToken ?? session.tokens.idToken };
        return t;
      })
      .catch(() => null)
      .finally(() => {
        session.refreshing = undefined;
      });
    const renewed = await session.refreshing;
    if (!renewed) {
      store.delete(session.id);
      return null;
    }
    return renewed.accessToken;
  }

  function sameOrigin(req: IncomingMessage): boolean {
    const origin = req.headers.origin;
    return origin === undefined || origin === config.publicOrigin;
  }

  function json(res: ServerResponse, status: number, body: unknown, headers: OutgoingHttpHeaders = {}): void {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
    res.end(JSON.stringify(body));
  }

  function redirect(res: ServerResponse, location: string, headers: OutgoingHttpHeaders = {}): void {
    res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...headers });
    res.end();
  }

  function upstreamHeaders(req: IncomingMessage, token?: string): OutgoingHttpHeaders {
    const headers: OutgoingHttpHeaders = {};
    for (const [k, v] of Object.entries(req.headers)) if (!STRIPPED_REQUEST_HEADERS.has(k) && v !== undefined) headers[k] = v;
    const forwarded = req.headers['x-real-ip'] ?? req.socket.remoteAddress;
    if (forwarded) headers['x-forwarded-for'] = String(forwarded);
    headers['x-forwarded-proto'] = config.cookieSecure ? 'https' : 'http';
    if (token) headers.authorization = `Bearer ${token}`;
    return headers;
  }

  /** Relais HTTP en flux (corps multipart des imports compris). `onUnauthorized` : l'API a refusé le jeton. */
  function proxy(req: IncomingMessage, res: ServerResponse, target: URL, headers: OutgoingHttpHeaders, onUnauthorized?: () => void): void {
    const up = http.request({ hostname: target.hostname, port: target.port, method: req.method, path: req.url, headers }, (upRes) => {
      if (upRes.statusCode === 401) onUnauthorized?.();
      const out: OutgoingHttpHeaders = {};
      for (const [k, v] of Object.entries(upRes.headers)) if (!STRIPPED_RESPONSE_HEADERS.has(k) && v !== undefined) out[k] = v;
      res.writeHead(upRes.statusCode ?? 502, out);
      upRes.pipe(res);
    });
    up.on('error', () => {
      if (!res.headersSent) json(res, 502, { code: 'UPSTREAM_UNAVAILABLE', message: 'Service temporairement indisponible.' });
      else res.destroy();
    });
    res.on('close', () => up.destroy());
    req.pipe(up);
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://bff.local');
    const path = url.pathname;
    const method = req.method ?? 'GET';

    if (path === '/bff/login' && method === 'GET') {
      const state = randomToken(24);
      const { verifier, challenge } = newPkce();
      store.addPending(state, { verifier, returnTo: safeReturnTo(url.searchParams.get('returnTo')) });
      // Le `state` est lié à CE navigateur : un lien de retour forgé par un tiers ne peut pas ouvrir une session chez lui.
      return redirect(res, authorizeUrl(config, state, challenge), { 'Set-Cookie': cookie(LOGIN_COOKIE, state, 600, CALLBACK_PATH) });
    }

    if (path === CALLBACK_PATH && method === 'GET') {
      const state = url.searchParams.get('state');
      const code = url.searchParams.get('code');
      const clearLogin = cookie(LOGIN_COOKIE, '', 0, CALLBACK_PATH);
      const bound = state && parseCookies(req.headers.cookie)[LOGIN_COOKIE] === state;
      const pending = bound ? store.takePending(state) : null;
      if (!pending || !code) {
        // Connexion refusée, expirée ou rejouée : on recommence proprement (jamais d'erreur technique affichée).
        return redirect(res, url.searchParams.get('error') ? '/' : '/bff/login?returnTo=%2F', { 'Set-Cookie': clearLogin });
      }
      try {
        const tokens = await exchangeCode(config, code, pending.verifier, fetchImpl, now);
        // Changement d'utilisateur dans le même navigateur : l'ancienne session est fermée, pas laissée orpheline.
        store.delete(store.verify(parseCookies(req.headers.cookie)[SESSION_COOKIE]));
        const session = store.create(tokens);
        return redirect(res, pending.returnTo, { 'Set-Cookie': [cookie(SESSION_COOKIE, store.sign(session.id), config.sessionMaxSeconds), clearLogin] });
      } catch (err) {
        log({ level: 'warn', event: 'login_failed', reason: err instanceof OidcError ? err.message : 'erreur' });
        return redirect(res, '/', { 'Set-Cookie': clearLogin });
      }
    }

    if (path === LOGGED_OUT_PATH && method === 'GET') return redirect(res, '/bff/login?returnTo=%2F');

    if (path === '/bff/session' && method === 'GET') {
      const session = sessionOf(req);
      if (!session || !(await freshToken(session))) return json(res, 200, { authenticated: false });
      return json(res, 200, { authenticated: true, expiresAt: new Date(session.expiresAt).toISOString() });
    }

    if (path === '/bff/logout' && method === 'POST') {
      if (req.headers[CSRF_HEADER] !== '1' || !sameOrigin(req)) return json(res, 403, { code: 'CSRF', message: 'Requête refusée.' });
      const session = store.delete(store.verify(parseCookies(req.headers.cookie)[SESSION_COOKIE]));
      return json(res, 200, { logoutUrl: endSessionUrl(config, session?.tokens.idToken) }, { 'Set-Cookie': cookie(SESSION_COOKIE, '', 0) });
    }

    if (path.startsWith('/bff/')) return json(res, 404, { code: 'NOT_FOUND' });

    const isApi = path.startsWith('/api/');
    const isRealtime = path.startsWith('/socket.io/');
    if (isApi || isRealtime) {
      // Santé : relayée sans session (supervision).
      if (path.startsWith('/api/v1/health/')) return proxy(req, res, api, upstreamHeaders(req));
      if (UNSAFE.has(method) && (req.headers[CSRF_HEADER] !== '1' || !sameOrigin(req))) return json(res, 403, { code: 'CSRF', message: 'Requête refusée.' });
      // Formulaire de contact de la page d'accueil publique (24/11) : route publique de l'API, relayée sans session ni
      // jeton (CSRF contrôlé ci-dessus ; la limitation de débit est faite par l'API, sur l'adresse du visiteur).
      if (path === '/api/v1/contact' && method === 'POST') return proxy(req, res, api, upstreamHeaders(req));
      const session = sessionOf(req);
      const token = session ? await freshToken(session) : null;
      if (!session || !token) return json(res, 401, { code: 'SESSION_REQUIRED', message: 'Session expirée : reconnectez-vous.' });
      if (!limiter.allow(session.id)) return json(res, 429, { code: 'TOO_MANY_REQUESTS', message: 'Trop de requêtes : réessayez dans un instant.' }, { 'Retry-After': '60' });
      return proxy(req, res, api, upstreamHeaders(req, token), () => store.delete(session.id));
    }

    if (pages) return proxy(req, res, pages, { ...upstreamHeaders(req), cookie: req.headers.cookie ?? '' });
    return json(res, 404, { code: 'NOT_FOUND' });
  }

  /** WebSocket temps réel : session et origine contrôlées, jeton ajouté à la poignée de main, puis tunnel brut. */
  async function handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const path = new URL(req.url ?? '/', 'http://bff.local').pathname;
    const refuse = (status: number, text: string) => {
      socket.end(`HTTP/1.1 ${status} ${text}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    };
    let target = api;
    let headers: OutgoingHttpHeaders;
    if (path.startsWith('/socket.io/')) {
      if (req.headers.origin !== config.publicOrigin) return refuse(403, 'Forbidden');
      const session = sessionOf(req);
      const token = session ? await freshToken(session) : null;
      if (!token) return refuse(401, 'Unauthorized');
      headers = upstreamHeaders(req, token);
    } else if (pages) {
      target = pages; // développement : rechargement à chaud de Next.js
      headers = upstreamHeaders(req);
    } else {
      return refuse(404, 'Not Found');
    }
    headers.connection = 'Upgrade';
    headers.upgrade = req.headers.upgrade ?? 'websocket';
    const up = http.request({ hostname: target.hostname, port: target.port, method: 'GET', path: req.url, headers });
    up.on('upgrade', (upRes, upSocket, upHead) => {
      const lines = [`HTTP/1.1 ${upRes.statusCode} ${upRes.statusMessage}`];
      for (let i = 0; i < upRes.rawHeaders.length; i += 2) lines.push(`${upRes.rawHeaders[i]}: ${upRes.rawHeaders[i + 1]}`);
      socket.write(`${lines.join('\r\n')}\r\n\r\n`);
      if (upHead.length) socket.write(upHead);
      if (head.length) upSocket.write(head);
      upSocket.pipe(socket).pipe(upSocket);
      upSocket.on('error', () => socket.destroy());
      socket.on('error', () => upSocket.destroy());
    });
    up.on('response', (upRes) => {
      refuse(upRes.statusCode ?? 502, upRes.statusMessage ?? 'Bad Gateway');
      upRes.resume();
    });
    up.on('error', () => refuse(502, 'Bad Gateway'));
    up.end();
  }

  const server = http.createServer((req, res) => {
    const started = now();
    res.on('finish', () =>
      log({ t: new Date().toISOString(), method: req.method, path: (req.url ?? '').split('?')[0], status: res.statusCode, ms: now() - started }),
    );
    handle(req, res).catch(() => {
      if (!res.headersSent) json(res, 500, { code: 'INTERNAL', message: 'Erreur interne.' });
      else res.destroy();
    });
  });
  server.on('upgrade', (req, socket, head) => {
    handleUpgrade(req, socket, head).catch(() => socket.destroy());
  });
  setInterval(() => store.sweep(), 60_000).unref();
  return { server, store };
}
