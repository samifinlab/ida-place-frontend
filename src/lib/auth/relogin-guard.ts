/**
 * Garde contre les boucles de reconnexion automatique (incident de production du 24/11/2026).
 *
 * L'API refusait tous les jetons (clés JWKS injoignables) : `GET /me` → 401 → reconnexion automatique →
 * Keycloak (session SSO encore ouverte) renvoie aussitôt sur la page → `GET /me` → 401 → … la page se
 * rechargeait une soixantaine de fois par minute.
 *
 * Chaque reconnexion AUTOMATIQUE (401 de l'API, absence de session sur un écran protégé, renouvellement
 * refusé) est horodatée dans `sessionStorage` (propre à l'onglet, survit aux rechargements). Une nouvelle
 * reconnexion automatique est refusée — l'écran affiche alors un message bloquant — si :
 *  - la précédente date de moins de 30 s (l'identification vient d'aboutir et la session est déjà refusée) ;
 *  - ou deux ont déjà eu lieu dans les 2 dernières minutes (une troisième ferait une boucle plus lente).
 * Un `GET /me` réussi efface la garde ; « Réessayer » l'efface aussi, puis relance UNE connexion.
 *
 * `sessionStorage` peut être indisponible (navigation privée, stockage bloqué) : chaque accès est protégé ;
 * sans stockage, la garde ne bloque jamais (comportement antérieur).
 */
const STORAGE_KEY = 'ida.autoRelogin';
/** Délai sous lequel un nouveau 401 suit « immédiatement » une reconnexion automatique. */
export const RELOGIN_COOLDOWN_MS = 30_000;
/** Fenêtre de comptage des reconnexions automatiques. */
export const RELOGIN_WINDOW_MS = 120_000;
/** Nombre maximal de reconnexions automatiques dans la fenêtre. */
export const RELOGIN_MAX_IN_WINDOW = 2;

function read(): number[] {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is number => typeof v === 'number' && Number.isFinite(v)) : [];
  } catch {
    return [];
  }
}

function write(times: number[]): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(times));
  } catch {
    // stockage indisponible : garde inactive.
  }
}

/** Reconnexions automatiques encore dans la fenêtre de comptage. */
function recent(now: number): number[] {
  return read().filter((at) => at <= now && now - at < RELOGIN_WINDOW_MS);
}

/** Une reconnexion automatique maintenant relancerait-elle une boucle ? */
export function isAutoReloginBlocked(now = Date.now()): boolean {
  const times = recent(now);
  if (times.length === 0) return false;
  if (now - Math.max(...times) < RELOGIN_COOLDOWN_MS) return true;
  return times.length >= RELOGIN_MAX_IN_WINDOW;
}

/** Horodate une reconnexion automatique (juste avant la redirection). */
export function recordAutoRelogin(now = Date.now()): void {
  write([...recent(now), now]);
}

/** Session confirmée (`GET /me` réussi), « Réessayer » ou déconnexion : la garde repart de zéro. */
export function clearAutoRelogin(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // stockage indisponible : rien à effacer.
  }
}
