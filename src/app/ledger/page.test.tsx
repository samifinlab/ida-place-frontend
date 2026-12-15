import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { mockFetchJson, renderWithProviders } from '@/test/render';
import { LedgerEntry, LedgerVerifyResult, MeResponse } from '@/lib/types';
import LedgerPage from './page';

const ME: MeResponse = {
  user: { id: 'dev-auditeur', name: 'Auditeur CSA (dev)', email: 'auditeur@csa.dz' },
  role: 'AUDITEUR_CSA',
  privileges: [],
};

/** `GET /ledger` renvoie une page `{ page, total, items }` (contrat backend SEC-13). */
function ledgerPage(items: LedgerEntry[]) {
  return { page: 1, total: items.length, items };
}

function entry(overrides: Partial<LedgerEntry> = {}): LedgerEntry {
  return {
    id: 'le-1',
    type: 'RECOURS_TRANSITION',
    ref: 'r-1',
    actor: 'dev-op',
    summary: 'Transition recours',
    at: new Date().toISOString(),
    hash: '11112222333344445555666677778888',
    prevHash: null,
    ...overrides,
  };
}

function fetchCallCount(): number {
  return (global.fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length;
}

/** Numéros (« #seq ») des lignes affichées, dans l'ordre du tableau. */
function shownSeqs(): string[] {
  return screen.getAllByText(/^#\d+$/).map((el) => el.textContent ?? '');
}

/**
 * Écran Journal scellé (/ledger, écran 13, Module XI) — retour client 15/12 : registre en tableau
 * (N°, Événement, Cible, Acteur, Date, Empreinte, détail dépliable), filtrable par type, recherche et
 * période ; vérification d'intégrité depuis l'en-tête, bandeau désignant l'entrée où la chaîne est rompue.
 */
describe('Écran Journal scellé (/ledger)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('affiche une entrée en ligne de tableau : numéro, événement lisible, résumé, cible, acteur, empreintes', async () => {
    mockFetchJson({ '/api/v1/me': ME, '/api/v1/ledger': ledgerPage([entry()]), '/api/v1/ledger/verify': { valid: true } as LedgerVerifyResult });

    renderWithProviders(<LedgerPage />);

    await waitFor(() => expect(screen.getByText('Recours mis à jour')).toBeInTheDocument());
    const row = screen.getByText('Recours mis à jour').closest('tr') as HTMLElement;
    expect(within(row).getByText('#1')).toBeInTheDocument();
    expect(within(row).getByText('Transition recours')).toBeInTheDocument();
    expect(within(row).getByText('r-1')).toBeInTheDocument();
    expect(within(row).getByText('dev-op')).toBeInTheDocument();
    expect(within(row).getByText('1111222233')).toBeInTheDocument();
    expect(screen.getByText('1 entrées au total')).toBeInTheDocument();
  });

  it('utilise le numéro d’ordre renvoyé par l’API, indépendant des filtres', async () => {
    mockFetchJson({ '/api/v1/me': ME, '/api/v1/ledger': ledgerPage([entry({ seq: 241 })]), '/api/v1/ledger/verify': { valid: true } as LedgerVerifyResult });

    renderWithProviders(<LedgerPage />);

    await waitFor(() => expect(shownSeqs()).toEqual(['#241']));
  });

  it('numérote les entrées en séquence décroissante (la plus récente en tête)', async () => {
    mockFetchJson({
      '/api/v1/me': ME,
      // L'API renvoie la liste triée seq ASC (la plus ancienne en premier) ; l'écran l'affiche la plus récente en tête.
      '/api/v1/ledger': ledgerPage([entry({ id: 'le-1', ref: 'r-1' }), entry({ id: 'le-2', ref: 'r-2' }), entry({ id: 'le-3', ref: 'r-3' })]),
      '/api/v1/ledger/verify': { valid: true } as LedgerVerifyResult,
    });

    renderWithProviders(<LedgerPage />);

    await waitFor(() => expect(shownSeqs()).toEqual(['#3', '#2', '#1']));
  });

  it('déplie le détail d’une entrée : code du type, empreintes complètes', async () => {
    mockFetchJson({
      '/api/v1/me': ME,
      '/api/v1/ledger': ledgerPage([entry({ prevHash: 'ffffeeeeddddccccbbbbaaaa99998888' })]),
      '/api/v1/ledger/verify': { valid: true } as LedgerVerifyResult,
    });

    renderWithProviders(<LedgerPage />);

    const toggle = await screen.findByRole('button', { name: 'Afficher le détail #1' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);

    expect(await screen.findByText('RECOURS_TRANSITION')).toBeInTheDocument();
    expect(screen.getByText('11112222333344445555666677778888')).toBeInTheDocument();
    expect(screen.getByText('ffffeeeeddddccccbbbbaaaa99998888')).toBeInTheDocument();
  });

  it("affiche l'état d'intégrité du chaînage (chaîne intègre)", async () => {
    mockFetchJson({ '/api/v1/me': ME, '/api/v1/ledger': ledgerPage([entry()]), '/api/v1/ledger/verify': { valid: true } as LedgerVerifyResult });

    renderWithProviders(<LedgerPage />);

    await waitFor(() => expect(screen.getByText('Chaîne intègre')).toBeInTheDocument());
  });

  it('chaîne rompue : le bandeau désigne l’entrée par son numéro et « Voir l’entrée » ouvre son détail', async () => {
    mockFetchJson({
      '/api/v1/me': ME,
      '/api/v1/ledger': ledgerPage([entry({ id: 'le-1', ref: 'r-1' }), entry({ id: 'le-2', ref: 'r-2' })]),
      '/api/v1/ledger/verify': { valid: false, brokenAt: 'le-2', reason: 'BROKEN_LINK' } as LedgerVerifyResult,
    });

    renderWithProviders(<LedgerPage />);

    const banner = await screen.findByRole('alert');
    await waitFor(() => expect(banner).toHaveTextContent('Chaîne rompue à l’entrée #2.'));
    expect(banner).toHaveTextContent('Son empreinte précédente ne correspond pas à l’entrée #1.');
    expect(screen.getByText('#2').closest('tr')).toHaveClass('is-broken');

    // jsdom n'implémente pas `scrollIntoView` (présent dans les navigateurs).
    const scrollIntoView = vi.fn();
    Object.assign(Element.prototype, { scrollIntoView });
    fireEvent.click(within(banner).getByRole('button', { name: 'Voir l’entrée' }));

    await waitFor(() => expect(screen.getByRole('button', { name: /#2$/ })).toHaveAttribute('aria-expanded', 'true'));
    expect(scrollIntoView).toHaveBeenCalled();
  });

  it('chaîne rompue sur une entrée non chargée : message générique, sans lien', async () => {
    mockFetchJson({ '/api/v1/me': ME, '/api/v1/ledger': ledgerPage([entry()]), '/api/v1/ledger/verify': { valid: false, brokenAt: 'le-7' } as LedgerVerifyResult });

    renderWithProviders(<LedgerPage />);

    const banner = await screen.findByRole('alert');
    expect(within(banner).queryByRole('button')).not.toBeInTheDocument();
  });

  it("le bouton « Vérifier l'intégrité » redéclenche immédiatement une vérification (en plus du polling)", async () => {
    mockFetchJson({ '/api/v1/me': ME, '/api/v1/ledger': ledgerPage([entry()]), '/api/v1/ledger/verify': { valid: true } as LedgerVerifyResult });

    renderWithProviders(<LedgerPage />);

    await waitFor(() => expect(screen.getByText('Chaîne intègre')).toBeInTheDocument());
    const callsBefore = fetchCallCount();

    fireEvent.click(screen.getByRole('button', { name: 'Vérifier l’intégrité' }));

    await waitFor(() => expect(fetchCallCount()).toBeGreaterThan(callsBefore));
  });

  // Retours 22/11 : bouton « Page du journal » (jamais relié) retiré ; export complet côté serveur.
  it('export : journal complet demandé au serveur avec le type choisi ; plus de bouton « Page du journal »', async () => {
    mockFetchJson({
      '/api/v1/me': ME,
      '/api/v1/ledger': ledgerPage([entry({ id: 'le-1', type: 'MATCHING', ref: 'm-1' })]),
      '/api/v1/ledger/verify': { valid: true } as LedgerVerifyResult,
      '/api/v1/ledger/export': 'seq;id',
    });
    const createUrl = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() });

    renderWithProviders(<LedgerPage />);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Exporter le journal' })).not.toBeDisabled());
    expect(screen.queryByRole('button', { name: 'Page du journal' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Tous les types'), { target: { value: 'MATCHING' } });
    fireEvent.click(screen.getByRole('button', { name: 'Exporter le journal' }));

    await waitFor(() => expect(createUrl).toHaveBeenCalled());
    const exportCall = vi
      .mocked(fetch)
      .mock.calls.map(([input]) => new URL(String(input)))
      .find((u) => u.pathname === '/api/v1/ledger/export');
    expect(exportCall?.searchParams.get('type')).toBe('MATCHING');
  });

  it('lit GET /ledger paginé, jamais plus de 100 entrées par page', async () => {
    mockFetchJson({ '/api/v1/me': ME, '/api/v1/ledger': ledgerPage([entry()]), '/api/v1/ledger/verify': { valid: true } as LedgerVerifyResult });
    renderWithProviders(<LedgerPage />);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Exporter le journal' })).not.toBeDisabled());
    const ledgerCalls = vi
      .mocked(fetch)
      .mock.calls.map(([input]) => new URL(String(input)))
      .filter((u) => u.pathname === '/api/v1/ledger');
    expect(ledgerCalls.length).toBeGreaterThan(0);
    for (const u of ledgerCalls) expect(Number(u.searchParams.get('pageSize'))).toBeLessThanOrEqual(100);
  });

  it('désactive l’export quand le journal est vide', async () => {
    mockFetchJson({ '/api/v1/me': ME, '/api/v1/ledger': ledgerPage([]), '/api/v1/ledger/verify': { valid: true } as LedgerVerifyResult });

    renderWithProviders(<LedgerPage />);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Exporter le journal' })).toBeDisabled());
  });

  it('le filtre par type affiche le bon décompte et restreint la liste', async () => {
    mockFetchJson({
      '/api/v1/me': ME,
      '/api/v1/ledger': ledgerPage([
        entry({ id: 'le-1', type: 'INGESTION', ref: 'i-1' }),
        entry({ id: 'le-2', type: 'INGESTION', ref: 'i-2' }),
        entry({ id: 'le-3', type: 'MATCHING', ref: 'm-1' }),
      ]),
      '/api/v1/ledger/verify': { valid: true } as LedgerVerifyResult,
    });

    renderWithProviders(<LedgerPage />);

    await waitFor(() => expect(screen.getByText('Tous les types (3)')).toBeInTheDocument());
    expect(screen.getByText('Ingestion (2)')).toBeInTheDocument();
    expect(screen.getByText('Matching (1)')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Tous les types'), { target: { value: 'MATCHING' } });

    await waitFor(() => expect(screen.queryByText(/i-1/)).not.toBeInTheDocument());
    expect(screen.getByText(/m-1/)).toBeInTheDocument();
  });

  it('la recherche libre filtre par référence, acteur ou empreinte', async () => {
    mockFetchJson({
      '/api/v1/me': ME,
      '/api/v1/ledger': ledgerPage([
        entry({ id: 'le-1', ref: 'r-1', actor: 'operateur-caat', hash: 'aaaa1111bbbb2222cccc3333dddd4444' }),
        entry({ id: 'le-2', ref: 'r-2', actor: 'operateur-saa', hash: 'eeee5555ffff6666aaaa7777bbbb8888' }),
      ]),
      '/api/v1/ledger/verify': { valid: true } as LedgerVerifyResult,
    });

    renderWithProviders(<LedgerPage />);

    await waitFor(() => expect(screen.getByText(/r-1/)).toBeInTheDocument());
    expect(screen.getByText(/r-2/)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Référence, acteur, empreinte…'), { target: { value: 'saa' } });

    await waitFor(() => expect(screen.queryByText(/r-1/)).not.toBeInTheDocument());
    expect(screen.getByText(/r-2/)).toBeInTheDocument();
  });

  it('pagine à 8 entrées par page', async () => {
    const entries = Array.from({ length: 9 }, (_, i) => entry({ id: `le-${i + 1}`, ref: `r-${i + 1}` }));
    mockFetchJson({ '/api/v1/me': ME, '/api/v1/ledger': ledgerPage(entries), '/api/v1/ledger/verify': { valid: true } as LedgerVerifyResult });

    renderWithProviders(<LedgerPage />);

    // Le plus récent en tête : la page 1 montre #9 à #2, la plus ancienne (#1) passe en page 2.
    await waitFor(() => expect(screen.getByText('1–8 sur 9 · Page 1 / 2')).toBeInTheDocument());
    expect(shownSeqs()).toEqual(['#9', '#8', '#7', '#6', '#5', '#4', '#3', '#2']);

    fireEvent.click(screen.getByRole('button', { name: 'Suivant' }));

    await waitFor(() => expect(shownSeqs()).toEqual(['#1']));
    expect(screen.getByText('9–9 sur 9 · Page 2 / 2')).toBeInTheDocument();
  });

  it('met en forme un résumé JSON du back en « clé valeur · clé valeur » (aucune valeur ajoutée)', async () => {
    mockFetchJson({
      '/api/v1/me': ME,
      '/api/v1/ledger': ledgerPage([entry({ summary: '{"type":"RETRAIT","state":"ANNULEE","company":"SAA"}' })]),
      '/api/v1/ledger/verify': { valid: true } as LedgerVerifyResult,
    });

    renderWithProviders(<LedgerPage />);

    await waitFor(() => expect(screen.getByText('type RETRAIT · state ANNULEE · company SAA')).toBeInTheDocument());
  });
});
