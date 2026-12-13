import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MeResponse, SettlementQuarter, SettlementQuarterMatrix, SettlementQuarterSummary } from '@/lib/types';
import { mockFetchRouter, renderWithProviders } from '@/test/render';
import QuarterPage from './page';

const PLACE: MeResponse = { user: { id: 'dev-op', name: 'Opérateur Place (dev)', email: 'operateur@finlab.dz' }, role: 'OPERATEUR_PLACE', privileges: [] };
const COMPANY: MeResponse = { user: { id: 'u-co', name: 'Corr. CAAT', email: 'c@caat.dz' }, role: 'CORRESPONDANT_IDA', privileges: [], company: 'CAAT' };
const AGENCY: MeResponse = { user: { id: 'u-ag', name: 'Agence Oran', email: 'a@caat.dz' }, role: 'AGENCE', privileges: [], company: 'CAAT', agency: 'AG-31-01' };

const QUARTER: SettlementQuarter = {
  quarter: '2026-Q4',
  positions: [{ from: 'CAAT', to: 'SAA', amount: 250_000 }],
  net: [
    { code: 'CAAT', net: 250_000 },
    { code: 'SAA', net: -250_000 },
  ],
};

const SUMMARY: SettlementQuarterSummary = {
  quarter: '2026-Q4',
  grossTotal: 400_000,
  bilateralNetTotal: 250_000,
  multilateralNetTotal: 250_000,
  reductionPct: 37.5,
  settledCount: 3,
  opposedCount: 1,
};

/** Trois compagnies : CAAT a 300 k de créances sur SAA, 80 k sur CASH ; SAA 50 k sur CAAT ; CASH 120 k sur SAA. */
const MATRIX: SettlementQuarterMatrix = {
  quarter: '2026-Q4',
  companies: ['CAAT', 'CASH', 'SAA'],
  cells: [
    { from: 'CAAT', to: 'SAA', amount: 300_000 },
    { from: 'SAA', to: 'CAAT', amount: 50_000 },
    { from: 'CAAT', to: 'CASH', amount: 80_000 },
    { from: 'CASH', to: 'SAA', amount: 120_000 },
  ],
};

/** Répond pour n'importe quel trimestre ; trace les chemins demandés. */
function mockQuarterApi(me: MeResponse = PLACE) {
  const asked: string[] = [];
  mockFetchRouter((pathname) => {
    asked.push(pathname);
    if (pathname === '/api/v1/me') return me;
    const m = /^\/api\/v1\/settlement\/quarter\/(\d{4}-Q[1-4])(\/\w+)?$/.exec(pathname);
    if (!m) return undefined;
    const [, q, sub] = m;
    if (sub === '/summary') return { ...SUMMARY, quarter: q };
    if (sub === '/matrix') return { ...MATRIX, quarter: q };
    return sub ? undefined : { ...QUARTER, quarter: q };
  });
  return asked;
}

const text = (el: Element) => (el.textContent ?? '').replace(/\s/g, ' ');

/** Écran Compensation trimestrielle (/quarter) — maquette du 13/12. */
describe('Écran Compensation trimestrielle (/quarter)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-15T10:00:00Z') });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('Sélection du trimestre', () => {
    it('trimestre en cours par défaut ; « trimestre suivant » désactivé, « précédent » charge T3', async () => {
      const asked = mockQuarterApi();
      renderWithProviders(<QuarterPage />);

      expect(await screen.findByRole('button', { name: 'T4 2026' })).toHaveAttribute('aria-haspopup', 'dialog');
      expect(screen.getByRole('button', { name: 'Trimestre suivant' })).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: 'Trimestre précédent' }));
      expect(await screen.findByRole('button', { name: 'T3 2026' })).toBeInTheDocument();
      await waitFor(() => expect(asked).toContain('/api/v1/settlement/quarter/2026-Q3'));
    });

    it('le sélecteur choisit l’année puis le trimestre ; les trimestres futurs sont grisés', async () => {
      vi.setSystemTime(new Date('2026-05-15T10:00:00Z'));
      const asked = mockQuarterApi();
      renderWithProviders(<QuarterPage />);

      fireEvent.click(await screen.findByRole('button', { name: 'T2 2026' }));
      const picker = screen.getByRole('dialog', { name: 'Choisir l’année et le trimestre' });
      expect(within(picker).getByText('2026')).toBeInTheDocument();
      expect(within(picker).getByRole('button', { name: 'T2' })).toHaveAttribute('aria-pressed', 'true');
      expect(within(picker).getByRole('button', { name: 'T3' })).toBeDisabled();
      expect(within(picker).getByRole('button', { name: 'T4' })).toBeDisabled();
      expect(within(picker).getByRole('button', { name: 'Année suivante' })).toBeDisabled();

      fireEvent.click(within(picker).getByRole('button', { name: 'Année précédente' }));
      expect(within(picker).getByText('2025')).toBeInTheDocument();
      // 2025 est la première année de la plateforme.
      expect(within(picker).getByRole('button', { name: 'Année précédente' })).toBeDisabled();
      fireEvent.click(within(picker).getByRole('button', { name: 'T4' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(await screen.findByRole('button', { name: 'T4 2025' })).toBeInTheDocument();
      await waitFor(() => expect(asked).toContain('/api/v1/settlement/quarter/2025-Q4'));
    });

    it('Échap ferme le sélecteur', async () => {
      mockQuarterApi();
      renderWithProviders(<QuarterPage />);

      fireEvent.click(await screen.findByRole('button', { name: 'T4 2026' }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  it('sous-titre : trimestre, nombre de compagnies, recours compensés et en opposition', async () => {
    mockQuarterApi();
    renderWithProviders(<QuarterPage />);

    expect(await screen.findByText('Compensation du T4 2026 · 3 compagnies · 3 recours compensés · 1 en opposition')).toBeInTheDocument();
  });

  it('KPI de la place : montants entiers, réduction des flux et recours compensés', async () => {
    mockQuarterApi();
    renderWithProviders(<QuarterPage />);

    const kpis = (await screen.findByText('Positions brutes')).closest('.q-kpis') as HTMLElement;
    await waitFor(() => expect(text(kpis)).toMatch(/400 000 DA/));
    expect(text(kpis)).toMatch(/Positions brutes/);
    expect(text(kpis)).toMatch(/Après netting bilatéral/);
    expect(text(kpis)).toMatch(/−37,5 % de flux/);
    expect(within(kpis).getByText('Recours compensés')).toBeInTheDocument();
    expect(within(kpis).queryByText(/Votre position nette/)).not.toBeInTheDocument();
  });

  it('plus d’avancement du lot, de bordereau, de diagramme de flux ni de grille tarifaire', async () => {
    const asked = mockQuarterApi();
    renderWithProviders(<QuarterPage />);

    await screen.findByText('Matrice des positions brutes');
    expect(screen.queryByText('Avancement du lot')).not.toBeInTheDocument();
    expect(screen.queryByText('Bordereau trimestriel')).not.toBeInTheDocument();
    expect(screen.queryByText(/Flux de règlement/)).not.toBeInTheDocument();
    expect(asked.some((p) => p.endsWith('/pipeline'))).toBe(false);
    expect(asked).not.toContain('/api/v1/pricing/grid');
  });

  describe('Positions nettes multilatérales', () => {
    it('place : une ligne par compagnie (à recevoir, à payer, position), triées, total de la place nul', async () => {
      mockQuarterApi();
      renderWithProviders(<QuarterPage />);

      const card = (await screen.findByText('Positions nettes multilatérales')).closest('section') as HTMLElement;
      expect(within(card).getByRole('button', { name: 'Télécharger la liste' })).toBeInTheDocument();
      const headers = within(card).getAllByRole('columnheader').map((h) => h.textContent);
      expect(headers.slice(0, 4)).toEqual(['Compagnie', 'À recevoir', 'À payer', 'Position']);

      await waitFor(() => expect(within(card).getAllByRole('row').length).toBe(5));
      const rows = within(card).getAllByRole('row').slice(1, 4).map(text);
      // CAAT : 380 k à recevoir, 50 k à payer ; CASH : 120 k / 80 k ; SAA : 50 k / 420 k.
      expect(rows[0]).toMatch(/CAAT.*380 000.*50 000.*\+330 000/);
      expect(rows[1]).toMatch(/CASH.*120 000.*80 000.*\+40 000/);
      expect(rows[2]).toMatch(/SAA.*50 000.*420 000.*−370 000/);
      expect(text(within(card).getAllByRole('row')[4])).toMatch(/Total de la place.*550 000.*550 000.*0/);
    });

    it('compte Compagnie : tableau masqué (positions des autres compagnies)', async () => {
      mockQuarterApi(COMPANY);
      renderWithProviders(<QuarterPage />);

      await screen.findByText('Règlements bilatéraux');
      expect(screen.queryByText('Positions nettes multilatérales')).not.toBeInTheDocument();
    });
  });

  describe('Vue compagnie', () => {
    it('position nette « à recevoir », règlement net multilatéral avec la place', async () => {
      mockQuarterApi(COMPANY);
      renderWithProviders(<QuarterPage />);

      const kpis = (await screen.findByText('Positions brutes')).closest('.q-kpis') as HTMLElement;
      await waitFor(() => expect(text(kpis)).toMatch(/\+330 000 DA/));
      expect(text(kpis)).toMatch(/Votre position nette · à recevoir/);

      const multi = screen.getByText('Règlement net multilatéral').closest('section') as HTMLElement;
      expect(within(multi).getByText('1 seul règlement avec la place')).toBeInTheDocument();
      expect(text(multi)).toMatch(/La place.*330 000 DA.*À recevoir.*CAAT/);
    });

    it('règlements bilatéraux : une ligne par partenaire, total égal à la position nette, avant la matrice', async () => {
      mockQuarterApi(COMPANY);
      renderWithProviders(<QuarterPage />);

      const card = (await screen.findByText('Règlements bilatéraux')).closest('section') as HTMLElement;
      expect(within(card).getByText('2 règlements si chaque paire réglait séparément')).toBeInTheDocument();
      const rows = within(card).getAllByRole('row').map(text);
      expect(rows[0]).toMatch(/Compagnie partenaire.*Vous doit.*Vous devez.*Solde/);
      // Tri par solde absolu décroissant : SAA (+250 k) puis CASH (+80 k).
      expect(rows[1]).toMatch(/SAA.*300 000.*50 000.*\+250 000.*à recevoir/);
      expect(rows[2]).toMatch(/CASH.*80 000.*—.*\+80 000.*à recevoir/);
      expect(rows[3]).toMatch(/Total · égal à votre position nette.*380 000.*50 000.*\+330 000/);

      const matrix = screen.getByText('Matrice des positions brutes').closest('section') as HTMLElement;
      expect(card.compareDocumentPosition(matrix) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('PV de validation-règlement : partenaires au choix, document actif une fois la compagnie choisie', async () => {
      mockQuarterApi(COMPANY);
      renderWithProviders(<QuarterPage />);

      const select = await screen.findByLabelText('Compagnie partenaire');
      const doc = screen.getByRole('button', { name: /PV de validation-règlement/ });
      expect(doc).toBeDisabled();
      expect(doc).toHaveTextContent('Choisissez une compagnie partenaire');
      await waitFor(() => expect(within(select).getAllByRole('option').map((o) => o.getAttribute('value'))).toEqual(['', 'CASH', 'SAA']));

      fireEvent.change(select, { target: { value: 'SAA' } });
      expect(doc).toBeEnabled();
      expect(doc).toHaveTextContent('CAAT ↔ SAA · PDF');
    });

    it('compte Agence : pas de PV de validation-règlement, règlements de son agence', async () => {
      mockQuarterApi(AGENCY);
      renderWithProviders(<QuarterPage />);

      await screen.findByText('Règlements bilatéraux');
      expect(screen.queryByText('PV de validation-règlement')).not.toBeInTheDocument();
      expect(screen.queryByText('Positions nettes multilatérales')).not.toBeInTheDocument();
    });
  });

  describe('Matrice des positions brutes', () => {
    it('montants compacts, montant exact en infobulle, cases vides « — », légende moins → plus', async () => {
      mockQuarterApi();
      renderWithProviders(<QuarterPage />);

      const table = await screen.findByRole('table', { name: 'Matrice des positions brutes' });
      const matrix = within(table);
      await waitFor(() => expect(matrix.getAllByText('300 k').length).toBeGreaterThan(0));
      expect(matrix.getByTitle(/^CAAT → SAA : 300\s000 DA$/)).toHaveTextContent('300 k');
      expect(matrix.getByTitle(/^CASH → CAAT : 0 DA$/)).toHaveTextContent('—');
      // Totaux : à recevoir par ligne (CAAT 380 k), à payer par colonne (SAA 420 k).
      expect(matrix.getByTitle(/^380\s000 DA$/)).toHaveTextContent('380 k');
      expect(matrix.getByTitle(/^420\s000 DA$/)).toHaveTextContent('420 k');

      const card = table.closest('section') as HTMLElement;
      expect(within(card).getByText('Ligne : créancier · colonne : débiteur · survolez une case pour le montant exact')).toBeInTheDocument();
      expect(text(card)).toMatch(/moins.*plus/);
    });
  });
});
