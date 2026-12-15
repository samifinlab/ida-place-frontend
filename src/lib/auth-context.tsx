'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import type { User } from 'oidc-client-ts';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { LandingPage } from '@/components/landing/LandingPage';
import { clearAllDrafts } from '@/lib/form-drafts';
import { useI18n } from '@/i18n/provider';
import { apiGet } from './api-client';
import { bffLoginUrl, bffLogout, fetchBffSession, isBffAuthBuild, navigateTo } from './auth/bff';
import { CALLBACK_PATH, getUserManager, LOGGED_OUT_PATH, signinRedirectCallbackOnce } from './auth/keycloak';
import { clearAutoRelogin, isAutoReloginBlocked, recordAutoRelogin } from './auth/relogin-guard';
import { setAccessTokenGetter, setUnauthorizedHandler } from './auth/session';
import { isLandingPath, LANDING_PATH } from './landing';
import { MeResponse } from './types';

/**
 * Session et identité de l'utilisateur — C.4/C.2.6, SEC-01.
 *
 * Deux modes, choisis AU BUILD :
 * - `keycloak` (production, et développement si configuré) : flux
 *   Authorization Code + PKCE (`auth/keycloak.ts`). Tant que la session
 *   n'est pas établie, aucun écran ni appel API n'est rendu ; le jeton reste
 *   en mémoire et est renouvelé automatiquement ; un 401 relance la
 *   connexion ; « Se déconnecter » ferme la session Keycloak.
 * - `dev` (développement local uniquement, `NEXT_PUBLIC_AUTH_MODE=dev`) :
 *   identité simulée par l'en-tête `x-dev-user` (voir `api-client.ts`).
 *
 * Rôle, compagnie et privilèges affichés proviennent de `GET /me`, que le
 * backend construit à partir des claims du jeton vérifié (`ida_place_role`
 * ou `realm_access.roles`, `company_id`) — jamais d'une valeur par défaut
 * du front. **Aucune règle d'autorisation n'est recodée côté front** : on ne
 * fait que lire ce que l'API renvoie (règle d'or C.1).
 */
/**
 * `anonymous` : visiteur sans session sur la page d'accueil publique (`lib/landing.ts`) — aucune redirection vers Keycloak tant qu'il ne clique pas « Se connecter ».
 * `blocked` : reconnexions automatiques en boucle (`auth/relogin-guard.ts`) — plus de redirection, message bloquant avec « Réessayer » / « Se déconnecter ».
 */
export type AuthStatus = 'loading' | 'authenticated' | 'redirecting' | 'loggedOut' | 'error' | 'anonymous' | 'blocked';

interface AuthContextValue {
  me: MeResponse | undefined;
  isLoading: boolean;
  error: unknown;
  hasPrivilege: (privilege: string) => boolean;
  /** Mode d'authentification effectif du build. */
  mode: 'dev' | 'keycloak' | 'bff';
  status: AuthStatus;
  /** Ferme la session Keycloak (sans effet en mode dev). */
  logout: () => void;
  /** Relance une connexion Keycloak (sans effet en mode dev). */
  login: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Fonction dupliquée dans ce fichier plutôt qu'importée (voir `api-client.ts`
 * pour le détail) : nécessaire dans LE MÊME fichier que la branche qu'elle
 * garde pour une élimination fiable du bundle de production, et nécessaire
 * sous forme de FONCTION (pas une constante figée à l'import) pour que
 * `vi.stubEnv` reste efficace dans les tests.
 */
function isDevAuthBuild(): boolean {
  return (process.env.NEXT_PUBLIC_DEMO_BUILD === 'true' || process.env.NODE_ENV !== 'production') && process.env.NEXT_PUBLIC_AUTH_MODE === 'dev';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  if (isDevAuthBuild()) {
    return <DevAuthProvider>{children}</DevAuthProvider>;
  }
  if (isBffAuthBuild()) {
    return <BffAuthProvider>{children}</BffAuthProvider>;
  }
  return <KeycloakAuthProvider>{children}</KeycloakAuthProvider>;
}

function useMeQuery(enabled: boolean) {
  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      const me = await apiGet<MeResponse>('/me');
      // Session acceptée par l'API : la garde contre les boucles de reconnexion repart de zéro.
      clearAutoRelogin();
      return me;
    },
    enabled,
  });
}

function DevAuthProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { data, isLoading, error } = useMeQuery(true);
  const value = useMemo<AuthContextValue>(
    () => ({
      me: data,
      isLoading,
      error,
      hasPrivilege: (privilege: string) => data?.privileges.includes(privilege) ?? false,
      mode: 'dev',
      status: 'authenticated',
      logout: () => {},
      login: () => {},
    }),
    [data, isLoading, error],
  );
  return (
    <AuthContext.Provider value={value}>
      {pathname === LANDING_PATH ? <LandingPage signedIn onEnter={() => router.push('/')} /> : children}
    </AuthContext.Provider>
  );
}

function currentLocation(): string {
  return `${window.location.pathname}${window.location.search}`;
}

/** Destination après connexion : chemin interne uniquement (jamais d'URL absolue, ni de retour vers les pages d'authentification). */
export function safeReturnTo(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return '/pilotage';
  if (value.startsWith(CALLBACK_PATH) || value.startsWith(LOGGED_OUT_PATH)) return '/pilotage';
  return value;
}

/**
 * Mode « bff » (2026-11-12) : la session vit côté serveur (BFF) — aucun jeton dans le navigateur. Connexion =
 * navigation vers `/bff/login` (le BFF mène l'échange avec Keycloak puis revient sur la page) ; déconnexion =
 * fermeture de la session BFF puis déconnexion Keycloak ; un 401 de l'API relance la connexion.
 */
function BffAuthProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>('loading');
  const redirectingRef = useRef(false);

  const login = useCallback((returnTo?: string) => {
    if (redirectingRef.current) return;
    redirectingRef.current = true;
    setStatus('redirecting');
    navigateTo(bffLoginUrl(safeReturnTo(returnTo ?? currentLocation())));
  }, []);

  // Reconnexion automatique (401, session absente) : refusée si elle relancerait une boucle (incident du 24/11).
  const autoLogin = useCallback(() => {
    if (redirectingRef.current) return;
    if (isAutoReloginBlocked()) {
      setStatus('blocked');
      return;
    }
    recordAutoRelogin();
    login();
  }, [login]);

  // « Réessayer » depuis le message bloquant : garde effacée, UNE connexion relancée (horodatée comme automatique,
  // pour qu'un nouveau refus immédiat réaffiche le message au lieu de reboucler).
  const retry = useCallback(() => {
    clearAutoRelogin();
    recordAutoRelogin();
    login();
  }, [login]);

  const logout = useCallback(() => {
    clearAutoRelogin();
    queryClient.clear();
    clearAllDrafts();
    bffLogout()
      .then((url) => navigateTo(url))
      .catch(() => setStatus('loggedOut'));
  }, [queryClient]);

  useEffect(() => {
    let cancelled = false;
    fetchBffSession()
      .then((open) => {
        if (cancelled) return;
        if (open) setStatus('authenticated');
        else if (isLandingPath(window.location.pathname)) setStatus('anonymous');
        else autoLogin();
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Un visiteur anonyme qui quitte la page d'accueil (lien, historique) doit se connecter.
  useEffect(() => {
    if (status === 'anonymous' && !isLandingPath(pathname)) login();
  }, [status, pathname, login]);

  // Session expirée côté BFF (401 de l'API) : reconnexion, sauf boucle (voir `autoLogin`).
  useEffect(() => {
    setUnauthorizedHandler(() => autoLogin());
    return () => setUnauthorizedHandler(null);
  }, [autoLogin]);

  const authenticated = status === 'authenticated';
  const { data, isLoading, error } = useMeQuery(authenticated);

  const value = useMemo<AuthContextValue>(
    () => ({
      me: data,
      isLoading: !authenticated || isLoading,
      error,
      hasPrivilege: (privilege: string) => data?.privileges.includes(privilege) ?? false,
      mode: 'bff',
      status,
      logout,
      login: () => login('/pilotage'),
    }),
    [data, isLoading, error, authenticated, status, logout, login],
  );

  let content: React.ReactNode;
  // Retour client 2026-11-17 : au retour de Keycloak, le BFF ramène sur `/` ; pendant la lecture de la
  // session, `/` affichait la page d'accueil publique puis basculait vers l'application. Sur `/`, la page
  // d'accueil n'apparaît donc qu'une fois l'absence de session constatée (`/accueil` reste immédiate).
  if ((status === 'anonymous' && isLandingPath(pathname)) || (status === 'loading' && pathname === LANDING_PATH)) {
    content = <LandingPage onLogin={() => login('/')} />;
  } else if (authenticated && pathname === LANDING_PATH) {
    content = <LandingPage signedIn onEnter={() => router.push('/')} />;
  } else if (authenticated) {
    content = children;
  } else {
    content = <AuthScreen status={status} onLogin={() => login('/pilotage')} onRetry={retry} onLogout={logout} />;
  }

  return <AuthContext.Provider value={value}>{content}</AuthContext.Provider>;
}

function KeycloakAuthProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');
  const redirectingRef = useRef(false);

  const login = useCallback((returnTo?: string) => {
    if (redirectingRef.current) return;
    redirectingRef.current = true;
    setStatus('redirecting');
    getUserManager()
      .signinRedirect({ state: { returnTo: safeReturnTo(returnTo ?? currentLocation()) } })
      .catch(() => {
        redirectingRef.current = false;
        setStatus('error');
      });
  }, []);

  // Reconnexion automatique (401, session absente ou expirée) : refusée si elle relancerait une boucle (incident du 24/11).
  const autoLogin = useCallback(() => {
    if (redirectingRef.current) return;
    if (isAutoReloginBlocked()) {
      setStatus('blocked');
      return;
    }
    recordAutoRelogin();
    login();
  }, [login]);

  // « Réessayer » depuis le message bloquant : garde effacée, UNE connexion relancée (voir le mode bff).
  const retry = useCallback(() => {
    clearAutoRelogin();
    recordAutoRelogin();
    login();
  }, [login]);

  const logout = useCallback(() => {
    clearAutoRelogin();
    const manager = getUserManager();
    setAccessTokenGetter(null);
    queryClient.clear();
    clearAllDrafts();
    void manager.signoutRedirect().catch(() => {
      // Keycloak injoignable : la session locale (mémoire) est tout de même effacée.
      void manager.removeUser();
      setUser(null);
      setStatus('loggedOut');
    });
  }, [queryClient]);

  // Établissement de la session au chargement (une seule fois par chargement de page).
  useEffect(() => {
    let cancelled = false;
    const manager = getUserManager();
    const path = window.location.pathname;

    async function init() {
      if (path === CALLBACK_PATH) {
        // StrictMode (développement) monte/démonte/remonte ce composant à
        // vide : les deux exécutions de cet effet attendent chacune le
        // MÊME échange de code (mémoïsé, module `keycloak.ts` — le code
        // d'autorisation est à usage unique), puis chacune applique le
        // résultat selon SON PROPRE `cancelled` ci-dessous, exactement
        // comme le reste de cette fonction — la 1ʳᵉ exécution (annulée
        // presque aussitôt) l'ignore, la 2ᵉ (qui survit) l'applique.
        const signedIn = await signinRedirectCallbackOnce(manager);
        if (cancelled) return;
        setUser(signedIn);
        setStatus('authenticated');
        router.replace(safeReturnTo((signedIn.state as { returnTo?: unknown } | undefined)?.returnTo));
        return;
      }
      if (path === LOGGED_OUT_PATH) {
        // Retour client 2026-11-12 : après la déconnexion Keycloak, on renvoie directement vers la
        // page de connexion (plus d'écran intermédiaire « Vous êtes déconnecté »). L'écran
        // `loggedOut` ne reste affiché que si Keycloak est injoignable (voir `logout`).
        login('/');
        return;
      }
      const existing = await manager.getUser();
      if (cancelled) return;
      if (existing && !existing.expired) {
        setUser(existing);
        setStatus('authenticated');
      } else if (isLandingPath(path)) {
        // Visiteur sans session sur la page d'accueil : pas de redirection automatique.
        setStatus('anonymous');
      } else {
        autoLogin();
      }
    }

    init().catch(() => {
      if (!cancelled) setStatus('error');
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Un visiteur anonyme qui quitte la page d'accueil (lien, historique) doit se connecter.
  useEffect(() => {
    if (status === 'anonymous' && !isLandingPath(pathname)) login();
  }, [status, pathname, login]);

  // Renouvellement du jeton (refresh token) et expiration de la session.
  useEffect(() => {
    const manager = getUserManager();
    const offLoaded = manager.events.addUserLoaded((renewed) => setUser(renewed));
    const offRenewError = manager.events.addSilentRenewError(() => autoLogin());
    const offExpired = manager.events.addAccessTokenExpired(() => autoLogin());
    const offSignedOut = manager.events.addUserSignedOut(() => autoLogin());
    return () => {
      offLoaded();
      offRenewError();
      offExpired();
      offSignedOut();
    };
  }, [autoLogin]);

  // Pont vers le client HTTP et le socket temps réel (jeton en mémoire uniquement).
  useEffect(() => {
    const manager = getUserManager();
    setAccessTokenGetter(async () => {
      const current = await manager.getUser();
      return current && !current.expired ? current.access_token : null;
    });
    setUnauthorizedHandler(() => autoLogin());
    return () => {
      setAccessTokenGetter(null);
      setUnauthorizedHandler(null);
    };
  }, [autoLogin]);

  const authenticated = status === 'authenticated' && !!user;
  const { data, isLoading, error } = useMeQuery(authenticated);

  const value = useMemo<AuthContextValue>(
    () => ({
      me: data,
      isLoading: !authenticated || isLoading,
      error,
      hasPrivilege: (privilege: string) => data?.privileges.includes(privilege) ?? false,
      mode: 'keycloak',
      status,
      logout,
      login: () => login('/pilotage'),
    }),
    [data, isLoading, error, authenticated, status, logout, login],
  );

  let content: React.ReactNode;
  // Pendant la lecture de la session (`loading`), `/accueil` s'affiche déjà ; `/` attend de savoir s'il y a
  // une session (retour de connexion : jamais d'accueil public entre Keycloak et l'application).
  if ((status === 'anonymous' && isLandingPath(pathname)) || (status === 'loading' && pathname === LANDING_PATH)) {
    // Après connexion, `/` redirige vers l'accueil du rôle (compagnie ou place).
    content = <LandingPage onLogin={() => login('/')} />;
  } else if (authenticated && pathname === LANDING_PATH) {
    content = <LandingPage signedIn onEnter={() => router.push('/')} />;
  } else if (authenticated && pathname !== CALLBACK_PATH) {
    content = children;
  } else {
    content = <AuthScreen status={status} onLogin={() => login('/pilotage')} onRetry={retry} onLogout={logout} />;
  }

  return <AuthContext.Provider value={value}>{content}</AuthContext.Provider>;
}

/** Écran affiché tant qu'aucune session n'est établie (aucune donnée métier, aucun appel API). */
function AuthScreen({ status, onLogin, onRetry, onLogout }: { status: AuthStatus; onLogin: () => void; onRetry: () => void; onLogout: () => void }) {
  const { t } = useI18n();
  const buttonStyle: React.CSSProperties = { padding: '8px 16px', borderRadius: 'var(--k-r-s)', border: '1px solid var(--k-pri)', background: 'var(--k-pri)', color: 'var(--k-on-pri)', font: 'inherit', cursor: 'pointer' };
  if (status === 'blocked') {
    // Reconnexions automatiques en boucle (`auth/relogin-guard.ts`) : message bloquant, plus aucune redirection.
    return (
      <main className="content" style={{ maxWidth: 520, margin: '15vh auto', textAlign: 'center' }}>
        <div role="alert">
          <h1 style={{ fontSize: 20, margin: '0 0 8px' }}>{t('auth.loop.title')}</h1>
          <p style={{ margin: '0 0 16px' }}>{t('auth.loop.text')}</p>
        </div>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button type="button" onClick={onRetry} style={buttonStyle}>
            {t('common.retry')}
          </button>
          <button type="button" onClick={onLogout} style={{ ...buttonStyle, background: 'transparent', color: 'var(--k-pri)' }}>
            {t('auth.logout')}
          </button>
        </div>
      </main>
    );
  }
  const message = status === 'loggedOut' ? t('auth.loggedOut') : status === 'error' ? t('auth.error') : status === 'loading' ? t('common.loading') : t('auth.connecting');
  const showButton = status === 'loggedOut' || status === 'error';
  return (
    <main className="content" style={{ maxWidth: 480, margin: '15vh auto', textAlign: 'center' }}>
      <p role="status" aria-live="polite">
        {message}
      </p>
      {showButton ? (
        <button type="button" onClick={onLogin} style={buttonStyle}>
          {t('auth.login')}
        </button>
      ) : null}
    </main>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth doit être utilisé sous AuthProvider');
  return ctx;
}

/** Affiche `children` uniquement si l'utilisateur courant détient le privilège donné. */
export function RequirePrivilege({ privilege, children }: { privilege: string; children: React.ReactNode }) {
  const { hasPrivilege } = useAuth();
  if (!hasPrivilege(privilege)) return null;
  return <>{children}</>;
}
