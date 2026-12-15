import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { productionEnvErrors } from '../../config/build-env';
import { Topbar } from '@/components/shell/Topbar';
import { ThemeProvider } from '@/components/theme-provider';
import { renderWithProviders } from '@/test/render';
import { apiGet, apiPost } from './api-client';
import { useAuth } from './auth-context';
import { isAutoReloginBlocked, recordAutoRelogin } from './auth/relogin-guard';
import { setUnauthorizedHandler } from './auth/session';

/**
 * Mode d'authentification « bff » (2026-11-12) : le navigateur n'a aucun jeton — session par cookie httpOnly
 * du BFF, connexion et déconnexion par navigation, en-tête `x-ida-bff` sur chaque appel.
 */

const navigateTo = vi.hoisted(() => vi.fn());
vi.mock('./auth/bff', async (importOriginal) => ({ ...(await importOriginal<typeof import('./auth/bff')>()), navigateTo }));

const ME = { user: { id: 'u1', name: 'Nadia B.', email: 'n@caat.dz' }, role: 'TRESORIER', privileges: ['synth'], company: 'CAAT' };

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
}

function stubFetch(routes: Record<string, { status?: number; body: unknown }>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), 'http://localhost');
      calls.push({ url: url.pathname, method: init?.method ?? 'GET', headers: (init?.headers ?? {}) as Record<string, string> });
      const r = routes[`${init?.method ?? 'GET'} ${url.pathname}`];
      return new Response(JSON.stringify(r?.body ?? { code: 'NOT_FOUND' }), { status: r ? (r.status ?? 200) : 404, headers: { 'Content-Type': 'application/json' } });
    }),
  );
  return calls;
}

function Probe() {
  const { me, logout } = useAuth();
  return (
    <div>
      <p>Écran protégé</p>
      <p>{me ? me.role : 'sans identité'}</p>
      <button type="button" onClick={logout}>
        déconnexion
      </button>
    </div>
  );
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_AUTH_MODE', 'bff');
  navigateTo.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  setUnauthorizedHandler(null);
  window.history.pushState({}, '', '/');
  window.sessionStorage.clear(); // garde contre les boucles de reconnexion
});

describe('AuthProvider — mode bff', () => {
  it('session ouverte : l’écran s’affiche, /me passe par le BFF avec x-ida-bff et sans jeton', async () => {
    window.history.pushState({}, '', '/cockpit');
    const calls = stubFetch({ 'GET /bff/session': { body: { authenticated: true } }, 'GET /api/v1/me': { body: ME } });
    renderWithProviders(<Probe />);
    expect(await screen.findByText('TRESORIER')).toBeInTheDocument();
    const me = calls.find((c) => c.url === '/api/v1/me')!;
    expect(me.headers['x-ida-bff']).toBe('1');
    expect(me.headers.Authorization).toBeUndefined();
    expect(navigateTo).not.toHaveBeenCalled();
  });

  it('sans session sur un écran protégé : connexion par le BFF avec la page de retour, aucun appel API', async () => {
    window.history.pushState({}, '', '/dossiers?claim=c-1');
    const calls = stubFetch({ 'GET /bff/session': { body: { authenticated: false } } });
    renderWithProviders(<Probe />);
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith('/bff/login?returnTo=%2Fdossiers%3Fclaim%3Dc-1'));
    expect(screen.queryByText('Écran protégé')).not.toBeInTheDocument();
    expect(calls.some((c) => c.url.startsWith('/api/'))).toBe(false);
  });

  it('déconnexion : ferme la session BFF (x-ida-bff) puis ouvre la déconnexion Keycloak', async () => {
    window.history.pushState({}, '', '/cockpit');
    const calls = stubFetch({
      'GET /bff/session': { body: { authenticated: true } },
      'GET /api/v1/me': { body: ME },
      'POST /bff/logout': { body: { logoutUrl: 'https://ida.test/auth/realms/ida-place/protocol/openid-connect/logout?x=1' } },
    });
    renderWithProviders(<Probe />);
    await screen.findByText('TRESORIER');
    await userEvent.setup().click(screen.getByRole('button', { name: 'déconnexion' }));
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith('https://ida.test/auth/realms/ida-place/protocol/openid-connect/logout?x=1'));
    expect(calls.find((c) => c.url === '/bff/logout')?.headers['x-ida-bff']).toBe('1');
  });
});

// Retour client 2026-11-13 : « l'utilisateur ne se déconnecte pas » — le menu utilisateur prenait la branche
// de développement en mode bff. Le VRAI bouton doit fermer la session BFF puis ouvrir la déconnexion Keycloak.
describe('Menu utilisateur — mode bff', () => {
  it('« Déconnexion » ferme la session BFF puis ouvre la déconnexion Keycloak', async () => {
    window.history.pushState({}, '', '/cockpit');
    const calls = stubFetch({
      'GET /bff/session': { body: { authenticated: true } },
      'GET /api/v1/me': { body: ME },
      'POST /bff/logout': { body: { logoutUrl: 'https://ida.test/auth/realms/ida-place/protocol/openid-connect/logout?id_token_hint=x' } },
    });
    renderWithProviders(
      <ThemeProvider>
        <Topbar onToggleNav={() => undefined} />
      </ThemeProvider>,
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Nadia B.' }));
    await user.click(screen.getByRole('menuitem', { name: 'Déconnexion' }));
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith('https://ida.test/auth/realms/ida-place/protocol/openid-connect/logout?id_token_hint=x'));
    expect(calls.find((c) => c.url === '/bff/logout')).toMatchObject({ method: 'POST', headers: { 'x-ida-bff': '1' } });
  });
});

describe('AuthProvider — mode bff, page d’accueil', () => {
  it('visiteur non connecté sur l’accueil : page d’accueil, aucune redirection ; un 401 (BFF antérieur) est compris aussi', async () => {
    for (const reply of [{ body: { authenticated: false } }, { status: 401, body: { code: 'SESSION_REQUIRED' } }]) {
      window.history.pushState({}, '', '/');
      stubFetch({ 'GET /bff/session': reply });
      const { unmount } = renderWithProviders(<Probe />);
      await waitFor(() => expect(screen.queryByText('Écran protégé')).not.toBeInTheDocument());
      await new Promise((r) => setTimeout(r, 50));
      expect(navigateTo).not.toHaveBeenCalled();
      unmount();
    }
  });

  // Retour client 2026-11-17 : au retour de Keycloak (BFF → `/`), la page d'accueil publique ne doit pas
  // apparaître le temps de lire la session.
  it('retour de connexion sur / : jamais la page d’accueil publique pendant la lecture de la session', async () => {
    window.history.pushState({}, '', '/');
    let openSession: (r: Response) => void = () => undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const path = new URL(typeof input === 'string' ? input : input.toString(), 'http://localhost').pathname;
        if (path === '/bff/session') return new Promise<Response>((resolve) => (openSession = resolve));
        return new Response(JSON.stringify(ME), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }),
    );
    renderWithProviders(<Probe />);
    expect(screen.getByRole('status')).toHaveTextContent('Chargement');
    expect(document.querySelector('.lp-hero')).toBeNull();
    openSession(new Response(JSON.stringify({ authenticated: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    expect(await screen.findByText('TRESORIER')).toBeInTheDocument();
    expect(document.querySelector('.lp-hero')).toBeNull();
  });
});

describe('client API — mode bff', () => {
  it('requêtes modifiantes : x-ida-bff, jamais de Bearer ; 401 déclenche la reconnexion', async () => {
    const calls = stubFetch({ 'POST /api/v1/recours': { body: {} }, 'GET /api/v1/me': { status: 401, body: { code: 'SESSION_REQUIRED' } } });
    await apiPost('/recours', { a: 1 });
    expect(calls[0].headers).toEqual({ 'Content-Type': 'application/json', 'x-ida-bff': '1' });
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    await expect(apiGet('/me')).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});

describe('garde du build de production — mode bff', () => {
  it('accepte le mode bff sans configuration Keycloak publique (le BFF la porte)', () => {
    expect(productionEnvErrors({ NODE_ENV: 'production', NEXT_PUBLIC_AUTH_MODE: 'bff', NEXT_PUBLIC_API_URL: 'https://ida.example' })).toEqual([]);
  });
});

// Incident de production du 24/11 : l'API refusait tous les jetons (JWKS injoignable) — 401 → reconnexion →
// retour immédiat de Keycloak (SSO) → 401 → … une soixantaine de rechargements par minute.
describe('AuthProvider — mode bff, garde contre les boucles de reconnexion', () => {
  const LOGIN_COCKPIT = '/bff/login?returnTo=%2Fcockpit';

  it('premier 401 : reconnexion automatique, horodatée', async () => {
    window.history.pushState({}, '', '/cockpit');
    stubFetch({ 'GET /bff/session': { body: { authenticated: true } }, 'GET /api/v1/me': { status: 401, body: { code: 'UNAUTHORIZED' } } });
    renderWithProviders(<Probe />);
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith(LOGIN_COCKPIT));
    expect(navigateTo).toHaveBeenCalledTimes(1);
    expect(isAutoReloginBlocked()).toBe(true);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('nouveau 401 juste après une reconnexion automatique : plus de redirection, message bloquant ; « Réessayer » relance UNE connexion', async () => {
    recordAutoRelogin(Date.now() - 5_000);
    window.history.pushState({}, '', '/cockpit');
    stubFetch({ 'GET /bff/session': { body: { authenticated: true } }, 'GET /api/v1/me': { status: 401, body: { code: 'UNAUTHORIZED' } } });
    renderWithProviders(<Probe />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Connexion impossible');
    expect(alert).toHaveTextContent('la session est refusée juste après l’identification');
    expect(navigateTo).not.toHaveBeenCalled();
    expect(screen.queryByText('Écran protégé')).not.toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(navigateTo).toHaveBeenCalledTimes(1);
    expect(navigateTo).toHaveBeenCalledWith(LOGIN_COCKPIT);
    // La relance est horodatée : un nouveau refus immédiat réaffichera le message au lieu de reboucler.
    expect(isAutoReloginBlocked()).toBe(true);
  });

  it('message bloquant : « Se déconnecter » ferme la session BFF puis ouvre la déconnexion Keycloak', async () => {
    recordAutoRelogin(Date.now() - 5_000);
    window.history.pushState({}, '', '/cockpit');
    stubFetch({
      'GET /bff/session': { body: { authenticated: true } },
      'GET /api/v1/me': { status: 401, body: { code: 'UNAUTHORIZED' } },
      'POST /bff/logout': { body: { logoutUrl: 'https://ida.test/auth/logout' } },
    });
    renderWithProviders(<Probe />);
    await screen.findByRole('alert');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Se déconnecter' }));
    await waitFor(() => expect(navigateTo).toHaveBeenCalledWith('https://ida.test/auth/logout'));
    expect(navigateTo).not.toHaveBeenCalledWith(LOGIN_COCKPIT);
    expect(window.sessionStorage.length).toBe(0);
  });

  it('plus de deux reconnexions automatiques en deux minutes : message bloquant, même au-delà de 30 s', async () => {
    recordAutoRelogin(Date.now() - 100_000);
    recordAutoRelogin(Date.now() - 50_000);
    window.history.pushState({}, '', '/cockpit');
    stubFetch({ 'GET /bff/session': { body: { authenticated: true } }, 'GET /api/v1/me': { status: 401, body: { code: 'UNAUTHORIZED' } } });
    renderWithProviders(<Probe />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Connexion impossible');
    expect(navigateTo).not.toHaveBeenCalled();
  });

  it('GET /me réussi : la garde est effacée', async () => {
    recordAutoRelogin(Date.now() - 5_000);
    expect(isAutoReloginBlocked()).toBe(true);
    window.history.pushState({}, '', '/cockpit');
    stubFetch({ 'GET /bff/session': { body: { authenticated: true } }, 'GET /api/v1/me': { body: ME } });
    renderWithProviders(<Probe />);
    expect(await screen.findByText('TRESORIER')).toBeInTheDocument();
    expect(isAutoReloginBlocked()).toBe(false);
    expect(window.sessionStorage.length).toBe(0);
  });
});
