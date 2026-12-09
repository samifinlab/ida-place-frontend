/**
 * Brouillons de formulaires longs (retour client 2026-11-17 : « Créer un dossier » perdait toute la saisie
 * sur une fermeture accidentelle ou un rechargement). Rangés dans le `localStorage` du navigateur, par
 * utilisateur, et effacés à l'envoi réussi, sur « Annuler »/« Recommencer » et à la déconnexion
 * (`clearAllDrafts`, appelée par `AuthProvider`). Ils contiennent des données personnelles (noms,
 * téléphone, plaques) : une session qui se termine sans déconnexion explicite (jeton expiré, onglet fermé)
 * ne les efface pas, d'où une durée de vie bornée (`DRAFT_MAX_AGE_MS`, une journée de travail) au-delà de
 * laquelle un brouillon est ignoré et supprimé.
 * Toute indisponibilité du stockage (navigation privée, quota) est ignorée : le formulaire marche sans.
 */
const PREFIX = 'ida-place.draft.';

/** Durée de vie d'un brouillon : 8 heures. */
export const DRAFT_MAX_AGE_MS = 8 * 60 * 60 * 1000;

interface StoredDraft<T> {
  savedAt: number;
  value: T;
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function loadDraft<T>(key: string, maxAgeMs = DRAFT_MAX_AGE_MS): T | null {
  try {
    const raw = storage()?.getItem(PREFIX + key);
    if (!raw) return null;
    const stored = JSON.parse(raw) as Partial<StoredDraft<T>>;
    if (typeof stored.savedAt !== 'number' || stored.value === undefined || Date.now() - stored.savedAt > maxAgeMs) {
      clearDraft(key);
      return null;
    }
    return stored.value;
  } catch {
    return null;
  }
}

export function saveDraft(key: string, value: unknown): void {
  try {
    storage()?.setItem(PREFIX + key, JSON.stringify({ savedAt: Date.now(), value } satisfies StoredDraft<unknown>));
  } catch {
    // Stockage plein ou interdit : le brouillon n'est simplement pas conservé.
  }
}

export function clearDraft(key: string): void {
  try {
    storage()?.removeItem(PREFIX + key);
  } catch {
    // ignoré
  }
}

/** Efface tous les brouillons (déconnexion). */
export function clearAllDrafts(): void {
  const s = storage();
  if (!s) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < s.length; i += 1) {
      const k = s.key(i);
      if (k?.startsWith(PREFIX)) keys.push(k);
    }
    keys.forEach((k) => s.removeItem(k));
  } catch {
    // ignoré
  }
}
