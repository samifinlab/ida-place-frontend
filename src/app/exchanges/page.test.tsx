import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { mockFetchRouter, renderWithProviders } from '@/test/render';
import { MeResponse, RecoursItem, SettlementQuarterClosure } from '@/lib/types';
import ExchangesPage from './page';

// Navigation réelle vers la fiche d'un recours (`router.push`, remplace l'ancien panneau à côté
// de la liste) — surcharge le stub générique de `next/navigation` (vitest.setup.ts) pour exposer
// un espion sur `push` propre à ce fichier de test.
const pushMock = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  usePathname: () => '/exchanges',
  useRouter: () => ({ push: pushMock, replace: vi.fn(), back: vi.fn() }),
}));

const ME_WITH_EXCHANGE: MeResponse = {
  user: { id: 'dev-correspondant', name: 'Correspondant IDA (dev)', email: 'correspondant@compagnie.dz' },
  role: 'CORRESPONDANT_IDA',
  privileges: ['exchange'],
  // Compagnie destinataire des recours de test (to: 'SAA') : accepter/opposer lui reviennent (SEC-17).
  company: 'SAA',
};

function recoursItem(overrides: Partial<RecoursItem> = {}): RecoursItem {
  return {
    id: 'r-1',
    reference: 'REC-2026-00296',
    claimId: 'c-1',
    from: 'CAAT',
    to: 'SAA',
    state: 'EN_ATTENTE',
    requestSentAt: new Date().toISOString(),
    amount: 150_000,
    timer: { timerType: 'SILENCE_ART10', deadlineAt: new Date(Date.now() + 5 * 86_400_000).toISOString(), remainingDays: 5, expired: false },
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

function mockExchangesApi(me: MeResponse, items: RecoursItem[]) {
  mockFetchRouter((pathname, url) => {
    if (pathname === '/api/v1/me') return me;
    if (pathname === '/api/v1/recours/counters') {
      return { TOUS: items.length, EN_ATTENTE: items.length, OPPOSITION: 0, CONTESTATION: 0, COMMISSION: 0, REGLE: 0, REJETE: 0, FORCLOS: 0 };
    }
    if (pathname === '/api/v1/recours') {
      const page = Number(url.searchParams.get('page') ?? '1');
      const q = url.searchParams.get('q')?.toLowerCase();
      const filtered = q ? items.filter((r) => [r.id, r.claimId, r.from, r.to].some((v) => v.toLowerCase().includes(q))) : items;
      return { page, total: filtered.length, items: filtered };
    }
    return undefined;
  });
}

/**
 * Variante qui respecte RÉELLEMENT `filter` (contrairement à `mockExchangesApi`
 * ci-dessus, qui renvoie toujours la même liste quel que soit l'onglet —
 * suffisant pour les tests existants, pas pour vérifier le sous-classement
 * REGLE) et mocke `GET /settlement/quarter/closures` — nécessaire pour les
 * tests de sous-onglets "Accepté/silence" / "Réglé/compensé".
 */
function mockExchangesApiWithClosures(me: MeResponse, items: RecoursItem[], closures: SettlementQuarterClosure[]) {
  mockFetchRouter((pathname, url) => {
    if (pathname === '/api/v1/me') return me;
    if (pathname === '/api/v1/settlement/quarter/closures') return closures;
    if (pathname === '/api/v1/recours/counters') {
      const counters: Record<string, number> = { TOUS: items.length, EN_ATTENTE: 0, OPPOSITION: 0, CONTESTATION: 0, COMMISSION: 0, REGLE: 0, REJETE: 0, FORCLOS: 0 };
      for (const r of items) counters[r.state] = (counters[r.state] ?? 0) + 1;
      return counters;
    }
    if (pathname === '/api/v1/recours') {
      const page = Number(url.searchParams.get('page') ?? '1');
      const filterParam = url.searchParams.get('filter');
      const q = url.searchParams.get('q')?.toLowerCase();
      let filtered = filterParam && filterParam !== 'TOUS' ? items.filter((r) => r.state === filterParam) : items;
      if (q) filtered = filtered.filter((r) => [r.id, r.claimId, r.from, r.to].some((v) => v.toLowerCase().includes(q)));
      return { page, total: filtered.length, items: filtered };
    }
    return undefined;
  });
}

/**
 * Registre des recours (`/exchanges`, liste seule depuis la séparation
 * liste/détail du 2026-11-04) — onglets avec compteurs, recherche,
 * pagination, sous-onglets REGLE, et navigation vers la fiche d'un recours
 * (`/exchanges/[id]`, testée séparément dans `ExchangeDetail.test.tsx`) au
 * clic sur une ligne.
 */
describe('Registre des recours (/exchanges)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    pushMock.mockClear();
  });

  it('affiche la file des recours : parties A et B (créancier / débiteur indiqué), montant, sans colonne d’échéance (client 16/12)', async () => {
    mockExchangesApi(ME_WITH_EXCHANGE, [recoursItem()]);
    renderWithProviders(<ExchangesPage />);

    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
    const table = screen.getByRole('table');
    expect(within(table).getByText('c-1')).toBeInTheDocument();
    expect(within(table).getByText(/150\s?000/)).toBeInTheDocument();
    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent ?? '');
    expect(headers).toEqual(expect.arrayContaining(['Partie A', 'Partie B']));
    expect(headers.some((h) => /échéance|→/i.test(h))).toBe(false);
    const cells = within(table.querySelector('tbody tr') as HTMLElement).getAllByRole('cell');
    // Recours présenté par A : A est créancière, B débitrice.
    expect(cells[headers.indexOf('Partie A')]).toHaveTextContent(/CAAT.*Créancier/);
    expect(cells[headers.indexOf('Partie B')]).toHaveTextContent(/SAA.*Débiteur/);
  });

  // Retour client 2026-11-10 : plus d'onglets (ils débordaient) — liste déroulante « État » comme l'onglet Dossiers.
  it('propose tous les états dans la liste déroulante « État », dont Réglés, Rejetés et Annulés', async () => {
    mockExchangesApi(ME_WITH_EXCHANGE, [recoursItem()]);
    renderWithProviders(<ExchangesPage />);

    const select = await screen.findByLabelText('État');
    const labels = within(select).getAllByRole('option').map((o) => o.textContent);
    expect(labels[0]).toMatch(/^Tous les états/);
    expect(labels.some((l) => /^Réglés/.test(l ?? ''))).toBe(true);
    expect(labels.some((l) => /^Rejetés/.test(l ?? ''))).toBe(true);
    expect(labels.some((l) => /^Annulés/.test(l ?? ''))).toBe(true);
    expect(screen.queryByRole('tab', { name: /réglés/i })).not.toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Rechercher : n° recours, dossier, compagnie' })).toBeInTheDocument();
  });

  // Incident 2026-11-09 : un recours annulé sort de « Tous » et n'est listé que sous son propre filtre.
  it('état « Annulés » : interroge `filter=ANNULE` et affiche l’état « Annulé »', async () => {
    mockExchangesApiWithClosures(ME_WITH_EXCHANGE, [recoursItem({ id: 'r-9', claimId: 'c-9', state: 'ANNULE', timer: { timerType: 'AUCUN', remainingDays: 0, expired: false } })], []);
    renderWithProviders(<ExchangesPage />);

    fireEvent.change(await screen.findByLabelText('État'), { target: { value: 'ANNULE' } });
    await waitFor(() => expect(within(screen.getByRole('table')).getByText('c-9')).toBeInTheDocument());
    expect(within(screen.getByRole('table')).getByText('Annulé')).toBeInTheDocument();
  });

  it('filtre la liste par recherche libre (n° recours, dossier, compagnie)', async () => {
    mockExchangesApi(ME_WITH_EXCHANGE, [recoursItem({ id: 'r-1', claimId: 'c-1' }), recoursItem({ id: 'r-2', claimId: 'c-2', from: 'CASH', to: 'CAAR' })]);
    renderWithProviders(<ExchangesPage />);

    await waitFor(() => expect(within(screen.getByRole('table')).getByText('c-1')).toBeInTheDocument());
    expect(within(screen.getByRole('table')).getByText('c-2')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/rechercher/i), { target: { value: 'CAAR' } });

    await waitFor(() => expect(within(screen.getByRole('table')).getByText('c-2')).toBeInTheDocument());
    expect(within(screen.getByRole('table')).queryByText('c-1')).not.toBeInTheDocument();
  });

  /** Le clic sur une ligne navigue vers sa fiche dédiée (`/exchanges/[id]`) — remplace l'ancien panneau à côté de la liste. */
  it('le clic sur une ligne navigue vers /exchanges/<id>', async () => {
    mockExchangesApi(ME_WITH_EXCHANGE, [recoursItem()]);
    renderWithProviders(<ExchangesPage />);
    const user = userEvent.setup();

    const row = (await screen.findByText('c-1')).closest('tr')!;
    await user.click(row);

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/exchanges/r-1'));
  });

  /**
   * Sous-onglets REGLE "Accepté/silence" / "Réglé/compensé" (décision Product
   * Owner 2026-10-18) — distinction PUREMENT côté client, à partir du
   * croisement `settledAt` ↔ `GET /settlement/quarter/closures`, voir
   * commentaire `RegleSubTab` dans `page.tsx`.
   */
  describe('Sous-onglets REGLE "Accepté/silence" / "Réglé/compensé"', () => {
    const CLOSURES: SettlementQuarterClosure[] = [{ period: '2026-Q1', closedAt: '2026-04-02T08:00:00.000Z', closedBy: 'UAR' }];

    const REGLE_Q1_COMPENSATED = recoursItem({
      id: 'r-q1',
      claimId: 'c-q1-compense',
      state: 'REGLE',
      settledAt: '2026-02-15T10:00:00.000Z', // 2026-Q1 — clôturé
      timer: { timerType: 'AUCUN', remainingDays: 0, expired: false },
    });
    const REGLE_Q2_SILENCE = recoursItem({
      id: 'r-q2',
      claimId: 'c-q2-silence',
      state: 'REGLE',
      settledAt: '2026-05-20T10:00:00.000Z', // 2026-Q2 — pas encore clôturé
      timer: { timerType: 'AUCUN', remainingDays: 0, expired: false },
    });
    const REGLE_NO_SETTLED_AT = recoursItem({
      id: 'r-no-date',
      claimId: 'c-no-date',
      state: 'REGLE',
      settledAt: undefined,
      timer: { timerType: 'AUCUN', remainingDays: 0, expired: false },
    });
    const EN_ATTENTE_ITEM = recoursItem({ id: 'r-attente', claimId: 'c-attente', state: 'EN_ATTENTE' });

    it('affiche les sous-onglets avec les bons compteurs en entrant sur REGLE', async () => {
      mockExchangesApiWithClosures(ME_WITH_EXCHANGE, [REGLE_Q1_COMPENSATED, REGLE_Q2_SILENCE, REGLE_NO_SETTLED_AT, EN_ATTENTE_ITEM], CLOSURES);
      renderWithProviders(<ExchangesPage />);

      const stateSelect = await screen.findByLabelText('État');
      fireEvent.change(stateSelect, { target: { value: 'REGLE' } });

      // 2 en silence (Q2 pas clôturé + sans settledAt) / 1 compensé (Q1 clôturé).
      await waitFor(() => expect(screen.getByRole('tab', { name: /accepté\/silence/i })).toHaveTextContent('2'));
      expect(screen.getByRole('tab', { name: /réglé\/compensé/i })).toHaveTextContent('1');
    });

    it('le sous-onglet "Réglé/compensé" n’affiche que les recours dont le trimestre de règlement est clôturé', async () => {
      mockExchangesApiWithClosures(ME_WITH_EXCHANGE, [REGLE_Q1_COMPENSATED, REGLE_Q2_SILENCE, REGLE_NO_SETTLED_AT], CLOSURES);
      renderWithProviders(<ExchangesPage />);

      const stateSelect = await screen.findByLabelText('État');
      fireEvent.change(stateSelect, { target: { value: 'REGLE' } });

      await waitFor(() => expect(screen.getByRole('tab', { name: /réglé\/compensé/i })).toBeInTheDocument());
      fireEvent.click(screen.getByRole('tab', { name: /réglé\/compensé/i }));

      await waitFor(() => expect(within(screen.getByRole('table')).getByText('c-q1-compense')).toBeInTheDocument());
      expect(within(screen.getByRole('table')).queryByText('c-q2-silence')).not.toBeInTheDocument();
      expect(within(screen.getByRole('table')).queryByText('c-no-date')).not.toBeInTheDocument();
    });

    it('le sous-onglet "Accepté/silence" affiche le trimestre non clôturé ET le recours sans `settledAt` (défensif, pas de plantage)', async () => {
      mockExchangesApiWithClosures(ME_WITH_EXCHANGE, [REGLE_Q1_COMPENSATED, REGLE_Q2_SILENCE, REGLE_NO_SETTLED_AT], CLOSURES);
      renderWithProviders(<ExchangesPage />);

      const stateSelect = await screen.findByLabelText('État');
      fireEvent.change(stateSelect, { target: { value: 'REGLE' } });

      // "Accepté/silence" est le sous-onglet par défaut.
      await waitFor(() => expect(within(screen.getByRole('table')).getByText('c-q2-silence')).toBeInTheDocument());
      expect(within(screen.getByRole('table')).getByText('c-no-date')).toBeInTheDocument();
      expect(within(screen.getByRole('table')).queryByText('c-q1-compense')).not.toBeInTheDocument();
    });

    it("n'affiche aucun sous-onglet sur un autre onglet de premier niveau (régression) — pagination serveur existante inchangée", async () => {
      mockExchangesApiWithClosures(ME_WITH_EXCHANGE, [REGLE_Q1_COMPENSATED, REGLE_Q2_SILENCE, EN_ATTENTE_ITEM], CLOSURES);
      renderWithProviders(<ExchangesPage />);

      await waitFor(() => expect(screen.getByText('c-attente')).toBeInTheDocument());
      expect(screen.queryByRole('tab', { name: /accepté\/silence/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('tab', { name: /réglé\/compensé/i })).not.toBeInTheDocument();
    });
  });
});
