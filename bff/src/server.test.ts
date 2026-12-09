// @vitest-environment node
import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BffConfig, loadConfig } from './config';
import { createBff, safeReturnTo } from './server';

/**
 * BFF IDA Place : connexion Keycloak côté serveur, relais authentifié vers l'API, CSRF, renouvellement,
 * déconnexion, WebSocket. Keycloak est simulé par `fetchImpl` ; l'API par un petit serveur HTTP local qui
 * renvoie les en-têtes reçus.
 */

const ORIGIN = 'https://ida.test';

interface Seen {
  method?: string;
  url?: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

let apiServer: http.Server;
let seen: Seen[];
let apiStatus = 200;
let bff: http.Server;
let base: string;
let clock = 1_700_000_000_000;
let tokenCalls: URLSearchParams[];
let tokenResponse: () => Response;

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));
}

function config(apiPort: number): BffConfig {
  return loadConfig({
    NODE_ENV: 'test',
    BFF_PUBLIC_ORIGIN: ORIGIN,
    BFF_API_UPSTREAM: `http://127.0.0.1:${apiPort}`,
    BFF_KEYCLOAK_PUBLIC_URL: `${ORIGIN}/auth`,
    BFF_KEYCLOAK_INTERNAL_URL: 'http://kc.internal/auth',
    BFF_KEYCLOAK_REALM: 'ida-place',
    BFF_KEYCLOAK_CLIENT_ID: 'ida-place-web',
    BFF_COOKIE_SECRET: 'x'.repeat(40),
    BFF_RATE_LIMIT_PER_MINUTE: '5',
  });
}

const tokens = (n: number, expiresIn = 300) =>
  new Response(JSON.stringify({ access_token: `access-${n}`, refresh_token: `refresh-${n}`, id_token: `id-${n}`, expires_in: expiresIn, refresh_expires_in: 1800 }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

beforeEach(async () => {
  seen = [];
  apiStatus = 200;
  tokenCalls = [];
  let n = 0;
  tokenResponse = () => tokens(++n);
  apiServer = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      res.writeHead(apiStatus, { 'Content-Type': 'application/json', 'Set-Cookie': 'leak=1' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  apiServer.on('upgrade', (req, socket) => {
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nX-Seen-Auth: ${req.headers.authorization ?? 'none'}\r\n\r\n`);
    socket.end();
  });
  const apiPort = await listen(apiServer);
  const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
    tokenCalls.push(new URLSearchParams(String(init?.body)));
    return tokenResponse();
  }) as typeof fetch;
  bff = createBff(config(apiPort), { fetchImpl, now: () => clock, log: () => {} }).server;
  base = `http://127.0.0.1:${await listen(bff)}`;
});

afterEach(async () => {
  await new Promise((r) => bff.close(r));
  await new Promise((r) => apiServer.close(r));
});

async function call(path: string, init: RequestInit & { cookie?: string } = {}) {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set('cookie', init.cookie);
  return fetch(`${base}${path}`, { ...init, headers, redirect: 'manual' });
}

function cookiesOf(res: Response): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(';');
    const i = pair.indexOf('=');
    out[pair.slice(0, i)] = decodeURIComponent(pair.slice(i + 1));
  }
  return out;
}

/** Parcours complet de connexion ; renvoie l'en-tête Cookie de session. */
async function login(returnTo = '/dossiers'): Promise<string> {
  const start = await call(`/bff/login?returnTo=${encodeURIComponent(returnTo)}`);
  const location = new URL(start.headers.get('location')!);
  const state = location.searchParams.get('state')!;
  const loginCookie = cookiesOf(start).ida_bff_login;
  const back = await call(`/auth/callback?code=abc&state=${state}`, { cookie: `ida_bff_login=${loginCookie}` });
  expect(back.status).toBe(302);
  expect(back.headers.get('location')).toBe(returnTo);
  return `ida_bff=${cookiesOf(back).ida_bff}`;
}

describe('BFF — connexion Keycloak côté serveur', () => {
  it('redirige vers Keycloak (PKCE S256, state, adresse de retour publique) et lie le state au navigateur', async () => {
    const res = await call('/bff/login?returnTo=%2Fcommission');
    expect(res.status).toBe(302);
    const u = new URL(res.headers.get('location')!);
    expect(`${u.origin}${u.pathname}`).toBe(`${ORIGIN}/auth/realms/ida-place/protocol/openid-connect/auth`);
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('redirect_uri')).toBe(`${ORIGIN}/auth/callback`);
    expect(cookiesOf(res).ida_bff_login).toBe(u.searchParams.get('state'));
    expect(res.headers.getSetCookie()[0]).toMatch(/HttpOnly; SameSite=Lax.*; Secure/);
  });

  it('échange le code côté serveur (avec le code_verifier) et ouvre une session par cookie httpOnly', async () => {
    const cookie = await login('/dossiers');
    expect(tokenCalls[0].get('grant_type')).toBe('authorization_code');
    expect(tokenCalls[0].get('code_verifier')).toBeTruthy();
    expect(cookie).toMatch(/^ida_bff=.+\..+$/);
    const s = await call('/bff/session', { cookie });
    expect(s.status).toBe(200);
    expect(await s.json()).toMatchObject({ authenticated: true });
  });

  it('refuse un retour sans le cookie de connexion du navigateur (lien forgé) — aucune session', async () => {
    const start = await call('/bff/login');
    const state = new URL(start.headers.get('location')!).searchParams.get('state');
    const back = await call(`/auth/callback?code=abc&state=${state}`);
    expect(back.headers.get('location')).toBe('/bff/login?returnTo=%2F');
    expect(cookiesOf(back).ida_bff).toBeUndefined();
    expect(tokenCalls).toHaveLength(0);
  });

  it('un state ne sert qu’une fois', async () => {
    const start = await call('/bff/login');
    const state = new URL(start.headers.get('location')!).searchParams.get('state');
    const loginCookie = `ida_bff_login=${cookiesOf(start).ida_bff_login}`;
    await call(`/auth/callback?code=abc&state=${state}`, { cookie: loginCookie });
    const replay = await call(`/auth/callback?code=abc&state=${state}`, { cookie: loginCookie });
    expect(cookiesOf(replay).ida_bff).toBeUndefined();
  });

  it('nouvelle connexion dans le même navigateur (changement d’utilisateur) : l’ancienne session est fermée', async () => {
    const first = await login('/cockpit');
    const start = await call('/bff/login');
    const state = new URL(start.headers.get('location')!).searchParams.get('state');
    const back = await call(`/auth/callback?code=def&state=${state}`, { cookie: `ida_bff_login=${cookiesOf(start).ida_bff_login}; ${first}` });
    const second = `ida_bff=${cookiesOf(back).ida_bff}`;
    expect(second).not.toBe(first);
    expect(await (await call('/bff/session', { cookie: first })).json()).toEqual({ authenticated: false });
    expect(await (await call('/bff/session', { cookie: second })).json()).toMatchObject({ authenticated: true });
  });

  it('n’accepte qu’un chemin interne comme destination', () => {
    expect(safeReturnTo('https://evil.example')).toBe('/');
    expect(safeReturnTo('//evil.example')).toBe('/');
    expect(safeReturnTo('/auth/callback')).toBe('/');
    expect(safeReturnTo('/dossiers?claim=1')).toBe('/dossiers?claim=1');
  });
});

describe('BFF — relais vers l’API', () => {
  it('sans session : 401, l’API n’est pas appelée ; la santé passe sans session', async () => {
    // /bff/session ne répond jamais 401 : un visiteur non connecté n'est pas une erreur (console propre).
    const s = await call('/bff/session');
    expect(s.status).toBe(200);
    expect(await s.json()).toEqual({ authenticated: false });
    expect((await call('/api/v1/me')).status).toBe(401);
    expect(seen).toHaveLength(0);
    expect((await call('/api/v1/health/ready')).status).toBe(200);
  });

  it('formulaire de contact public : POST /api/v1/contact relayé sans session ni jeton, CSRF toujours exigé', async () => {
    expect((await call('/api/v1/contact', { method: 'POST', body: '{}' })).status).toBe(403);
    expect((await call('/api/v1/contact', { method: 'POST', body: '{}', headers: { 'x-ida-bff': '1', origin: 'https://evil.example' } })).status).toBe(403);
    expect(seen).toHaveLength(0);
    const ok = await call('/api/v1/contact', { method: 'POST', body: '{"name":"A"}', headers: { 'x-ida-bff': '1', origin: ORIGIN, 'content-type': 'application/json', authorization: 'Bearer forged' } });
    expect(ok.status).toBe(200);
    expect(seen.at(-1)).toMatchObject({ method: 'POST', url: '/api/v1/contact', body: '{"name":"A"}' });
    expect(seen.at(-1)?.headers.authorization).toBeUndefined();
    // Seule cette route est publique : les autres restent soumises à la session.
    expect((await call('/api/v1/contact/x', { method: 'POST', body: '{}', headers: { 'x-ida-bff': '1', origin: ORIGIN } })).status).toBe(401);
    expect((await call('/api/v1/contact', { headers: { origin: ORIGIN } })).status).toBe(401);
  });

  it('ajoute le jeton, n’envoie jamais le cookie ni une identité fournie par le navigateur, ne renvoie pas de cookie de l’API', async () => {
    const cookie = await login();
    const res = await call('/api/v1/me?x=1', { cookie, headers: { authorization: 'Bearer forged', 'x-dev-user': 'ADMIN_UAR' } });
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(seen[0].url).toBe('/api/v1/me?x=1');
    expect(seen[0].headers.authorization).toBe('Bearer access-1');
    expect(seen[0].headers.cookie).toBeUndefined();
    expect(seen[0].headers['x-dev-user']).toBeUndefined();
  });

  it('CSRF : une requête modifiante exige x-ida-bff et la même origine', async () => {
    const cookie = await login();
    expect((await call('/api/v1/recours', { method: 'POST', cookie, body: '{}' })).status).toBe(403);
    expect((await call('/api/v1/recours', { method: 'POST', cookie, body: '{}', headers: { 'x-ida-bff': '1', origin: 'https://evil.example' } })).status).toBe(403);
    const ok = await call('/api/v1/recours', { method: 'POST', cookie, body: '{"a":1}', headers: { 'x-ida-bff': '1', origin: ORIGIN, 'content-type': 'application/json' } });
    expect(ok.status).toBe(200);
    expect(seen.at(-1)).toMatchObject({ method: 'POST', body: '{"a":1}' });
  });

  it('renouvelle le jeton avant expiration ; échec du renouvellement = session fermée (401)', async () => {
    const cookie = await login();
    clock += 290_000; // 10 s avant l'expiration : marge de 30 s dépassée
    await call('/api/v1/me', { cookie });
    expect(tokenCalls.at(-1)?.get('grant_type')).toBe('refresh_token');
    expect(seen.at(-1)?.headers.authorization).toBe('Bearer access-2');
    clock += 290_000;
    tokenResponse = () => new Response('{}', { status: 400 });
    expect((await call('/api/v1/me', { cookie })).status).toBe(401);
    expect(await (await call('/bff/session', { cookie })).json()).toEqual({ authenticated: false });
  });

  it('jeton refusé par l’API (401) : la session est fermée', async () => {
    const cookie = await login();
    apiStatus = 401;
    expect((await call('/api/v1/me', { cookie })).status).toBe(401);
    apiStatus = 200;
    expect((await call('/api/v1/me', { cookie })).status).toBe(401);
  });

  it('limite le débit par session (429)', async () => {
    const cookie = await login();
    for (let i = 0; i < 5; i++) expect((await call('/api/v1/me', { cookie })).status).toBe(200);
    expect((await call('/api/v1/me', { cookie })).status).toBe(429);
  });

  it('un cookie falsifié ne donne aucun accès', async () => {
    const cookie = await login();
    const forged = cookie.replace(/\.[^.]+$/, '.AAAA');
    expect((await call('/api/v1/me', { cookie: forged })).status).toBe(401);
  });
});

describe('BFF — déconnexion', () => {
  it('ferme la session, efface le cookie et renvoie la déconnexion Keycloak (id_token_hint)', async () => {
    const cookie = await login();
    expect((await call('/bff/logout', { method: 'POST', cookie })).status).toBe(403);
    const res = await call('/bff/logout', { method: 'POST', cookie, headers: { 'x-ida-bff': '1', origin: ORIGIN } });
    const { logoutUrl } = (await res.json()) as { logoutUrl: string };
    const u = new URL(logoutUrl);
    expect(u.pathname).toBe('/auth/realms/ida-place/protocol/openid-connect/logout');
    expect(u.searchParams.get('id_token_hint')).toBe('id-1');
    expect(u.searchParams.get('post_logout_redirect_uri')).toBe(`${ORIGIN}/auth/logged-out`);
    expect(cookiesOf(res).ida_bff).toBe('');
    expect((await call('/api/v1/me', { cookie })).status).toBe(401);
  });

  it('après Keycloak, /auth/logged-out renvoie directement à la connexion', async () => {
    expect((await call('/auth/logged-out')).headers.get('location')).toBe('/bff/login?returnTo=%2F');
  });
});

describe('BFF — WebSocket temps réel', () => {
  function upgrade(headers: Record<string, string>): Promise<string> {
    const port = Number(new URL(base).port);
    return new Promise((resolve) => {
      const s = net.connect(port, '127.0.0.1', () => {
        const lines = ['GET /socket.io/?EIO=4&transport=websocket HTTP/1.1', 'Host: ida.test', 'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ=='];
        for (const [k, v] of Object.entries(headers)) lines.push(`${k}: ${v}`);
        s.write(`${lines.join('\r\n')}\r\n\r\n`);
      });
      let data = '';
      s.on('data', (c) => (data += c));
      s.on('close', () => resolve(data));
      s.on('error', () => resolve(data));
    });
  }

  it('refuse une autre origine ou l’absence de session ; sinon ajoute le jeton à la poignée de main', async () => {
    const cookie = await login();
    expect(await upgrade({ Origin: 'https://evil.example', Cookie: cookie })).toMatch(/^HTTP\/1.1 403/);
    expect(await upgrade({ Origin: ORIGIN })).toMatch(/^HTTP\/1.1 401/);
    const ok = await upgrade({ Origin: ORIGIN, Cookie: cookie, Authorization: 'Bearer forged' });
    expect(ok).toMatch(/^HTTP\/1.1 101/);
    expect(ok).toMatch(/X-Seen-Auth: Bearer access-1/);
  });
});
