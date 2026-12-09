import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearAllDrafts, DRAFT_MAX_AGE_MS, loadDraft, saveDraft } from './form-drafts';

describe('brouillons de formulaires (retour client 2026-11-17)', () => {
  afterEach(() => {
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it('relit un brouillon récent, ignore et supprime un brouillon trop ancien', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-17T08:00:00Z'));
    saveDraft('k', { a: 1 });
    expect(loadDraft('k')).toEqual({ a: 1 });
    vi.setSystemTime(new Date(Date.parse('2026-11-17T08:00:00Z') + DRAFT_MAX_AGE_MS + 1));
    expect(loadDraft('k')).toBeNull();
    expect(window.localStorage.getItem('ida-place.draft.k')).toBeNull();
  });

  it('ignore un contenu illisible ou d’un ancien format ; la déconnexion efface tous les brouillons et seulement eux', () => {
    window.localStorage.setItem('ida-place.draft.vieux', JSON.stringify({ step: 1 }));
    window.localStorage.setItem('ida-place.draft.casse', '{');
    window.localStorage.setItem('autre-cle', 'garde');
    expect(loadDraft('vieux')).toBeNull();
    expect(loadDraft('casse')).toBeNull();
    saveDraft('a', 1);
    saveDraft('b', 2);
    clearAllDrafts();
    expect(Object.keys(window.localStorage).filter((k) => k.startsWith('ida-place.draft.'))).toEqual([]);
    expect(window.localStorage.getItem('autre-cle')).toBe('garde');
  });
});
