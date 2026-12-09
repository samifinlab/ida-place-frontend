import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MeResponse, StatsSummary, WilayaPopulation, WilayaStat } from '@/lib/types';
import { mockFetchRouter, renderWithProviders } from '@/test/render';
import StatsPage from './page';

/**
 * Écran 11 — décisions PO §3 (« Pour 100 000 hab. ») et §4 (comparatif IRSAM).
 * `per100k` n'est calculé par le back que pour une année étudiée (`?year=`) ;
 * la référence IRSAM n'est comparée qu'une fois validée UAR. Aucune valeur en
 * dur (le « 74 j » de la maquette n'est jamais affiché).
 */

const YEAR = new Date().getUTCFullYear();
const ME: MeResponse = { user: { id: 'u', name: 'Opérateur', email: 'op@uar.dz' }, role: 'OPERATEUR_PLACE', privileges: [] };

function wilaya(code: string, name: string, col: number, overrides: Partial<WilayaStat> = {}): WilayaStat {
  return { code, name, col, row: 1, declarations: 0, montants: 0, per100k: null, populationRef: null, ...overrides };
}

const ALL_YEARS: WilayaStat[] = [wilaya('16', 'Alger', 1, { declarations: 120 }), wilaya('31', 'Oran', 2, { declarations: 80 })];

const FOR_YEAR: WilayaStat[] = [
  wilaya('16', 'Alger', 1, {
    declarations: 60,
    per100k: 1.83,
    populationRef: { population: 3_280_000, referenceYear: 2024, sourceType: 'ESTIMATION_ONS', sourceRef: 'ONS 2024' },
  }),
  wilaya('31', 'Oran', 2, { declarations: 40 }),
];

const POPULATION: WilayaPopulation = {
  id: 'p1',
  wilayaCode: '16',
  referenceYear: 2024,
  population: 3_280_000,
  sourceType: 'ESTIMATION_ONS',
  sourceRef: 'ONS 2024',
  createdBy: 'u-op',
  createdAt: '2026-10-18T00:00:00.000Z',
  valid: true,
};

const SUMMARY: StatsSummary = { declarations: 200, oppositionRatePct: 16, settledAmount: 1_000, avgSettlementDays: 24.5, irsam: null, irsamStatus: 'NON_RENSEIGNE', baremeCodes: { items: [], sansValeur: 0 }, vehicleCategories: { items: [], sansValeur: 0 } };

function mockStats({ populations = [] as WilayaPopulation[], summary = SUMMARY } = {}) {
  const wilayaCalls: string[] = [];
  mockFetchRouter((pathname, url) => {
    if (pathname === '/api/v1/me') return ME;
    if (pathname === '/api/v1/stats/summary') return summary;
    if (pathname === '/api/v1/stats/monthly') return [{ month: `${YEAR}-01`, declarations: 1, econstat: 1, autresCanaux: 0, annexes2: 0, oppositions: 0, indemnises: 0 }];
    if (pathname === '/api/v1/referential/wilaya-populations') return populations;
    if (pathname === '/api/v1/stats/wilayas') {
      const year = url.searchParams.get('year');
      wilayaCalls.push(year ?? '');
      return year ? FOR_YEAR : ALL_YEARS;
    }
    return undefined;
  });
  return { wilayaCalls };
}

describe('Écran 11 — mesures de la carte et comparatif IRSAM', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('retour client 30/11 : plus de mesure « Pour 100 000 hab. »', () => {
    it('ni onglet ni note d’indisponibilité, avec ou sans population et année', async () => {
      mockStats({ populations: [POPULATION] });
      renderWithProviders(<StatsPage />);
      const user = userEvent.setup();

      await waitFor(() => expect(screen.getByTitle(/16 · Alger : 120/)).toBeInTheDocument());
      expect(screen.getByRole('tab', { name: 'Déclarations' })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: 'Montants' })).toBeInTheDocument();
      expect(screen.queryByRole('tab', { name: 'Pour 100 000 hab.' })).not.toBeInTheDocument();
      expect(screen.queryByText(/Choisissez une année étudiée|Aucune population de référence saisie/)).not.toBeInTheDocument();

      await user.selectOptions(screen.getByLabelText('Année étudiée'), String(YEAR));
      await waitFor(() => expect(screen.getByTitle(/16 · Alger : 60/)).toBeInTheDocument());
      expect(screen.queryByRole('tab', { name: 'Pour 100 000 hab.' })).not.toBeInTheDocument();
    });
  });

  describe('retour client 29/11 : plus de tuile « Référence IRSAM »', () => {
    for (const [status, irsam] of [
      ['NON_RENSEIGNE', null],
      ['EN_ATTENTE_VALIDATION', null],
      [
        'VALIDE',
        { value: 30, periodFrom: '2025-01-01', periodTo: '2025-12-31', sourceRef: 'E-Recours 2025', measureDefinition: { startEvent: 'a', endEvent: 'b', scope: 'c' }, deltaDays: -5.5 },
      ],
    ] as const) {
      it(`aucune tuile IRSAM (${status})`, async () => {
        mockStats({ summary: { ...SUMMARY, irsamStatus: status, irsam } as StatsSummary });
        renderWithProviders(<StatsPage />);

        expect(await screen.findByText('Délai moyen de règlement')).toBeInTheDocument();
        expect(screen.queryByText(/IRSAM/)).not.toBeInTheDocument();
        expect(screen.queryByText('Non disponible')).not.toBeInTheDocument();
        // Client 06/12 : carte « Adoption e-constat » retirée (4 cartes).
        expect(document.querySelectorAll('.kpi')).toHaveLength(4);
      });
    }
  });
});
