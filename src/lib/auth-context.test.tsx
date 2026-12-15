import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetchRequests, renderWithProviders } from '@/test/render';
import { safeReturnTo, useAuth } from './auth-context';
import { recordAutoRelogin } from './auth/relogin-guard';

/**
 * Mode Keycloak (SEC-01) : `oidc-client-ts` est remplacé par un faux
 * `UserManager` — on vérifie le comportement de la session (redirection
 * vers Keycloak, rendu conditionné à la session, Bearer, déconnexion), pas
 * la bibliothèque elle-même.
 */
const fakeManager = {
  getUser: vi.fn(),
  signinRedirect: vi.fn(),
  signinRedirectCallback: vi.fn(),
  signoutRedirect: vi.fn(),
  removeUser: vi.fn(),
  events: {
    addUserLoaded: vi.fn(() => () => {}),
    addSilentRenewError: vi.fn(() => () => {}),
    addAccessTokenExpired: vi.fn(() => () => {}),
    addUserSignedOut: vi.fn(() => () => {}),
  },
};

vi.mock('./auth/keycloak', () => ({
  CALLBACK_PATH: '/auth/callback',
  LOGGED_OUT_PATH: '/auth/logged-out',
  getUserManager: () => fakeManager,
  // Même mémoïsation que la vraie implémentation (voir keycloak.ts) : un seul test de ce fichier ne fait qu'un appel, donc transparent ici.
  signinRedirectCallbackOnce: (mgr: typeof fakeManager) => mgr.signinRedirectCallback(),
}));

const ME = { user: { id: 'u1', name: 'Nadia B.', email: 'n@caat.dz' }, role: 'TRESORIER', privileges: ['synth'], company: 'CAAT' };

function Probe() {
  const { me, logout } = useAuth();
  return (
    <div>
      <p>Écran protégé</p>
      <p>{me ? `${me.role} / ${me.company}` : 'sans identité'}</p>
      <button type="button" onClick={logout}>
        déconnexion
      </button>
    </div>
  );
}

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_AUTH_MODE', 'keycloak');
  for (const fn of [fakeManager.getUser, fakeManager.signinRedirect, fakeManager.signinRedirectCallback, fakeManager.signoutRedirect, fakeManager.removeUser]) fn.mockReset();
  fakeManager.signinRedirect.mockResolvedValue(undefined);
  fakeManager.signoutRedirect.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  window.sessionStorage.clear(); // garde contre les boucles de reconnexion
});

describe('AuthProvider — mode Keycloak (SEC-01)', () => {
  it('sans session sur un écran protégé : redirige vers Keycloak et ne rend ni écran ni appel API', async () => {
    window.history.pushState({}, '', '/cockpit');
    fakeManager.getUser.mockResolvedValue(null);
    const fetchFn = mockFetchRequests(() => ({ body: ME }));

    renderWithProviders(<Probe />);

    await waitFor(() => expect(fakeManager.signinRedirect).toHaveBeenCalledTimes(1));
    expect(fakeManager.signinRedirect.mock.calls[0][0]).toEqual({ state: { returnTo: '/cockpit' } });
    expect(screen.queryByText('Écran protégé')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Connexion en cours');
    expect(fetchFn).not.toHaveBeenCalled();
    window.history.pushState({}, '', '/');
  });

  // Retour client 2026-11-12 : après la déconnexion, retour direct à la page de connexion Keycloak.
  it('retour de déconnexion (/auth/logged-out) : renvoie directement vers la connexion, sans écran intermédiaire', async () => {
    window.history.pushState({}, '', '/auth/logged-out');
    const fetchFn = mockFetchRequests(() => ({ body: ME }));

    renderWithProviders(<Probe />);

    await waitFor(() => expect(fakeManager.signinRedirect).toHaveBeenCalledTimes(1));
    expect(fakeManager.signinRedirect.mock.calls[0][0]).toEqual({ state: { returnTo: '/' } });
    expect(screen.queryByText('Vous êtes déconnecté d’IDA Place.')).not.toBeInTheDocument();
    expect(fakeManager.getUser).not.toHaveBeenCalled();
    expect(fetchFn).not.toHaveBeenCalled();
    window.history.pushState({}, '', '/');
  });

  // Retour client 2026-11-11 : page d'accueil publique (lib/landing.ts).
  it('sans session sur « / » : affiche la page d’accueil, sans redirection ni appel API ; « Se connecter » lance Keycloak', async () => {
    fakeManager.getUser.mockResolvedValue(null);
    const fetchFn = mockFetchRequests(() => ({ body: ME }));

    renderWithProviders(<Probe />);

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(/Indemnisez l'assuré,\s*compensez entre compagnies/);
    expect(screen.queryByText('Écran protégé')).not.toBeInTheDocument();
    expect(fakeManager.signinRedirect).not.toHaveBeenCalled();
    expect(fetchFn).not.toHaveBeenCalled();

    await userEvent.click(screen.getAllByRole('link', { name: 'Se connecter' })[0]);
    await waitFor(() => expect(fakeManager.signinRedirect).toHaveBeenCalledTimes(1));
    expect(fakeManager.signinRedirect.mock.calls[0][0]).toEqual({ state: { returnTo: '/' } });
  });

  it('jeton expiré sur un écran protégé : relance la connexion', async () => {
    window.history.pushState({}, '', '/exchanges');
    fakeManager.getUser.mockResolvedValue({ expired: true, access_token: 'vieux' });
    mockFetchRequests(() => ({ body: ME }));
    renderWithProviders(<Probe />);
    await waitFor(() => expect(fakeManager.signinRedirect).toHaveBeenCalled());
    window.history.pushState({}, '', '/');
  });

  it('avec session : rend l’écran, appelle /me en Bearer, rôle et compagnie issus de /me', async () => {
    fakeManager.getUser.mockResolvedValue({ expired: false, access_token: 'jeton-123' });
    const fetchFn = mockFetchRequests(({ pathname }) => (pathname === '/api/v1/me' ? { body: ME } : undefined));

    renderWithProviders(<Probe />);

    expect(await screen.findByText('TRESORIER / CAAT')).toBeInTheDocument();
    const init = fetchFn.mock.calls[0][1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer jeton-123');
    expect((init.headers as Record<string, string>)['x-dev-user']).toBeUndefined();
    expect(fakeManager.signinRedirect).not.toHaveBeenCalled();
  });

  it('déconnexion : ferme la session Keycloak', async () => {
    fakeManager.getUser.mockResolvedValue({ expired: false, access_token: 'jeton' });
    mockFetchRequests(() => ({ body: ME }));
    renderWithProviders(<Probe />);

    await userEvent.click(await screen.findByRole('button', { name: 'déconnexion' }));
    expect(fakeManager.signoutRedirect).toHaveBeenCalledTimes(1);
  });

  it('401 de l’API : relance la connexion', async () => {
    fakeManager.getUser.mockResolvedValue({ expired: false, access_token: 'jeton-révoqué' });
    mockFetchRequests(() => ({ status: 401, body: { code: 'UNAUTHORIZED', message: 'Jeton invalide' } }));
    renderWithProviders(<Probe />);
    await waitFor(() => expect(fakeManager.signinRedirect).toHaveBeenCalledTimes(1));
  });

  // Incident du 24/11 : 401 → reconnexion → retour immédiat (SSO) → 401 → … en boucle.
  it('401 juste après une reconnexion automatique : plus de redirection, message bloquant ; « Réessayer » relance une connexion', async () => {
    recordAutoRelogin(Date.now() - 5_000);
    window.history.pushState({}, '', '/cockpit');
    fakeManager.getUser.mockResolvedValue({ expired: false, access_token: 'jeton-refusé' });
    mockFetchRequests(() => ({ status: 401, body: { code: 'UNAUTHORIZED', message: 'Jeton invalide' } }));
    renderWithProviders(<Probe />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Connexion impossible');
    expect(fakeManager.signinRedirect).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(fakeManager.signinRedirect).toHaveBeenCalledTimes(1);
    expect(fakeManager.signinRedirect.mock.calls[0][0]).toEqual({ state: { returnTo: '/cockpit' } });
    window.history.pushState({}, '', '/');
  });
});

describe('safeReturnTo', () => {
  it('n’accepte que des chemins internes', () => {
    expect(safeReturnTo('/matching?x=1')).toBe('/matching?x=1');
    expect(safeReturnTo('https://evil.example')).toBe('/pilotage');
    expect(safeReturnTo('//evil.example')).toBe('/pilotage');
    expect(safeReturnTo('/\\evil.example')).toBe('/pilotage');
    expect(safeReturnTo('/auth/callback?code=x')).toBe('/pilotage');
    expect(safeReturnTo(undefined)).toBe('/pilotage');
  });
});
