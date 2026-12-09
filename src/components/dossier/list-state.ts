import type { SortOrder } from '@/components/ui/Table';

/**
 * État de la liste « Dossiers » (page, état, compagnie, agence, recherche, tri) gardé dans l'URL (retour client
 * 2026-11-17) : ouvrir une fiche (`/dossiers/[id]`) puis revenir — bouton « Retour aux dossiers » ou
 * retour du navigateur — retrouve la liste telle qu'on l'a laissée.
 */
export type ListSortKey = 'accidentDate' | 'createdAt';

export interface DossiersListState {
  page: number;
  state: string;
  company: string;
  /** Retour client 24/11 — agence (`GET /claims?agency=CODE`, `NONE` = dossiers sans agence). */
  agency: string;
  search: string;
  sort: { key: ListSortKey; order: SortOrder };
}

/** Tri par défaut : les dossiers les plus récemment créés d'abord (comportement historique). */
export const DEFAULT_LIST_STATE: DossiersListState = { page: 1, state: '', company: '', agency: '', search: '', sort: { key: 'createdAt', order: 'desc' } };

export function parseListState(params: URLSearchParams | null): DossiersListState {
  const get = (k: string) => params?.get(k) ?? '';
  const page = Number.parseInt(get('page'), 10);
  const sortKey = get('sort');
  const order = get('order');
  return {
    page: Number.isFinite(page) && page > 0 ? page : 1,
    state: get('state'),
    company: get('company'),
    agency: get('agency'),
    search: get('q'),
    sort: {
      key: sortKey === 'accidentDate' || sortKey === 'createdAt' ? sortKey : DEFAULT_LIST_STATE.sort.key,
      order: order === 'asc' || order === 'desc' ? order : DEFAULT_LIST_STATE.sort.order,
    },
  };
}

/** Paramètres d'URL de la liste — seules les valeurs différentes du défaut y figurent. */
export function listStateQuery(s: DossiersListState): string {
  const p = new URLSearchParams();
  if (s.page > 1) p.set('page', String(s.page));
  if (s.state) p.set('state', s.state);
  if (s.company) p.set('company', s.company);
  if (s.agency) p.set('agency', s.agency);
  if (s.search) p.set('q', s.search);
  if (s.sort.key !== DEFAULT_LIST_STATE.sort.key || s.sort.order !== DEFAULT_LIST_STATE.sort.order) {
    p.set('sort', s.sort.key);
    p.set('order', s.sort.order);
  }
  return p.toString();
}

/** Dernier état connu de la liste, et la fiche ouverte depuis elle (session du navigateur). */
const LIST_STORAGE_KEY = 'ida-place:dossiers-list';

export interface StoredListState {
  query: string;
  /** Fiche ouverte depuis la liste : « Retour aux dossiers » revient alors en arrière dans l'historique. */
  openedId?: string;
}

export function saveListState(value: StoredListState): void {
  try {
    window.sessionStorage.setItem(LIST_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Stockage indisponible (navigation privée…) : le retour se fera vers la liste par défaut.
  }
}

export function readListState(): StoredListState | null {
  try {
    const raw = window.sessionStorage.getItem(LIST_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredListState>;
    return typeof parsed.query === 'string' ? { query: parsed.query, openedId: typeof parsed.openedId === 'string' ? parsed.openedId : undefined } : null;
  } catch {
    return null;
  }
}

export function listHref(query: string): string {
  return query ? `/dossiers?${query}` : '/dossiers';
}
