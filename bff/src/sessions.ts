import { createHmac, timingSafeEqual } from 'node:crypto';
import { randomToken, TokenSet } from './oidc';

/**
 * Sessions du BFF, EN MÉMOIRE (une seule instance).
 *
 * - Le cookie ne porte qu'un identifiant aléatoire signé (HMAC-SHA256) : les jetons Keycloak ne quittent
 *   jamais le serveur ; supprimer l'entrée révoque la session immédiatement.
 * - Redémarrage du BFF = sessions perdues : l'appel suivant reçoit 401, le navigateur repasse par Keycloak,
 *   transparent tant que la session SSO Keycloak est active.
 * - Connexions en cours (state + code_verifier PKCE) : 10 minutes au plus, à usage unique.
 */
export const SESSION_COOKIE = 'ida_bff';

export interface Session {
  id: string;
  tokens: TokenSet;
  createdAt: number;
  /** Fin absolue de la session BFF (indépendante des renouvellements). */
  expiresAt: number;
  /** Renouvellement en cours (un seul à la fois par session). */
  refreshing?: Promise<TokenSet | null>;
}

export interface PendingLogin {
  verifier: string;
  returnTo: string;
  createdAt: number;
}

const PENDING_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING = 2000;

export class SessionStore {
  private readonly sessions = new Map<string, Session>();
  private readonly pending = new Map<string, PendingLogin>();

  constructor(
    private readonly secret: string,
    private readonly maxSessions: number,
    private readonly sessionMaxMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  sign(id: string): string {
    return `${id}.${createHmac('sha256', this.secret).update(id).digest('base64url')}`;
  }

  /** Identifiant d'un cookie signé, ou `null` si la signature est fausse. */
  verify(cookieValue: string | undefined): string | null {
    if (!cookieValue) return null;
    const dot = cookieValue.lastIndexOf('.');
    if (dot <= 0) return null;
    const id = cookieValue.slice(0, dot);
    const expected = Buffer.from(this.sign(id));
    const given = Buffer.from(cookieValue);
    return expected.length === given.length && timingSafeEqual(expected, given) ? id : null;
  }

  create(tokens: TokenSet): Session {
    this.sweep();
    if (this.sessions.size >= this.maxSessions) {
      // Protection mémoire : la plus ancienne session est fermée.
      const oldest = [...this.sessions.values()].sort((a, b) => a.createdAt - b.createdAt)[0];
      if (oldest) this.sessions.delete(oldest.id);
    }
    const now = this.now();
    const session: Session = { id: randomToken(32), tokens, createdAt: now, expiresAt: now + this.sessionMaxMs };
    this.sessions.set(session.id, session);
    return session;
  }

  get(id: string | null): Session | null {
    if (!id) return null;
    const s = this.sessions.get(id);
    if (!s) return null;
    const now = this.now();
    const refreshDead = s.tokens.refreshExpiresAt !== undefined && s.tokens.refreshExpiresAt <= now;
    if (s.expiresAt <= now || (refreshDead && s.tokens.accessExpiresAt <= now)) {
      this.sessions.delete(id);
      return null;
    }
    return s;
  }

  delete(id: string | null): Session | null {
    if (!id) return null;
    const s = this.sessions.get(id) ?? null;
    this.sessions.delete(id);
    return s;
  }

  addPending(state: string, login: Omit<PendingLogin, 'createdAt'>): void {
    this.sweep();
    if (this.pending.size >= MAX_PENDING) {
      const oldest = [...this.pending.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt)[0];
      if (oldest) this.pending.delete(oldest[0]);
    }
    this.pending.set(state, { ...login, createdAt: this.now() });
  }

  /** Connexion en cours pour ce `state`, consommée (usage unique). */
  takePending(state: string | null): PendingLogin | null {
    if (!state) return null;
    const p = this.pending.get(state);
    this.pending.delete(state);
    if (!p || this.now() - p.createdAt > PENDING_TTL_MS) return null;
    return p;
  }

  get size(): number {
    return this.sessions.size;
  }

  sweep(): void {
    const now = this.now();
    for (const [id, s] of this.sessions) {
      const refreshDead = s.tokens.refreshExpiresAt !== undefined && s.tokens.refreshExpiresAt <= now;
      if (s.expiresAt <= now || (refreshDead && s.tokens.accessExpiresAt <= now)) this.sessions.delete(id);
    }
    for (const [state, p] of this.pending) if (now - p.createdAt > PENDING_TTL_MS) this.pending.delete(state);
  }
}

/** Limitation de débit par clé (session ou adresse) : fenêtre glissante d'une minute. */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly perMinute: number,
    private readonly now: () => number = Date.now,
  ) {}

  allow(key: string): boolean {
    const now = this.now();
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= this.perMinute) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 20_000) this.hits.clear();
    return true;
  }
}
