import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { mockFetchJson, renderWithProviders } from '@/test/render';
import { MeResponse, MonthlyActivity, StatsSummary, WilayaStat } from '@/lib/types';
import StatsPage from './page';

const ME: MeResponse = {
  user: { id: 'dev-op', name: 'Opérateur Place (dev)', email: 'operateur@finlab.dz' },
  role: 'OPERATEUR_PLACE',
  privileges: [],
};

const WILAYAS: WilayaStat[] = [
  { code: '16', name: 'Alger', col: 1, row: 1, declarations: 120, montants: 5_000_000, per100k: null, populationRef: null },
  { code: '31', name: 'Oran', col: 2, row: 1, declarations: 80, montants: 3_000_000, per100k: null, populationRef: null },
];

const MONTHLY: MonthlyActivity[] = [
  { month: '2026-09', declarations: 90, econstat: 70, autresCanaux: 20, annexes2: 12, oppositions: 3, indemnises: 8 },
  { month: '2026-10', declarations: 110, econstat: 85, autresCanaux: 25, annexes2: 15, oppositions: 4, indemnises: 10 },
];

const SUMMARY: StatsSummary = { declarations: 200, oppositionRatePct: 16, settledAmount: 8_220_000, avgSettlementDays: 24.5,
  irsam: null,
  irsamStatus: 'NON_RENSEIGNE',
  baremeCodes: { items: [], sansValeur: 0 },
  vehicleCategories: { items: [], sansValeur: 0 },
};

function mockStatsApi(overrides: { wilayas?: WilayaStat[]; monthly?: MonthlyActivity[]; summary?: StatsSummary } = {}) {
  mockFetchJson({
    '/api/v1/me': ME,
    '/api/v1/stats/wilayas': overrides.wilayas ?? WILAYAS,
    '/api/v1/stats/monthly': overrides.monthly ?? MONTHLY,
    '/api/v1/stats/summary': overrides.summary ?? SUMMARY,
  });
}

/**
 * Écran Statistiques de la place (/stats, écran 11, Module H §6.10) — KPI de
 * synthèse, carte des wilayas (référentiel réel) avec bascule déclarations/
 * montants (« Pour 100 000 hab. » : voir `referentiels.test.tsx`), zones à forte sinistralité, activité
 * mensuelle réelle (Annexes 2/oppositions/réglés — RecoursModule) et
 * heures de sinistralité.
 */
describe('Écran Statistiques de la place (/stats)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('affiche les KPI de synthèse (déclarations, taux d’opposition, compensé, délai moyen)', async () => {
    mockStatsApi();
    renderWithProviders(<StatsPage />);

    await waitFor(() => expect(screen.getByText('200')).toBeInTheDocument());
    // Retour client 01/12 : unité « % » à côté de la valeur (`.kpi-unit`), cartes sur toute la largeur.
    expect(screen.getByText('16').closest('.kpi')).toHaveTextContent(/16\s%.*Taux d'opposition/);
    // Client 06/12 : carte « Adoption e-constat » retirée — 4 cartes.
    expect(document.querySelectorAll('.st-kpis .kpi')).toHaveLength(4);
    // Compensé en format compact (maquette « 8,22 M DA »), montant exact en infobulle.
    const settled = screen.getByText(/^8,22\s?M$/).closest('.kpi');
    expect(settled).toHaveTextContent(/8,22\s?M\s?DA/);
    expect(settled?.getAttribute('title')).toMatch(/8\s?220\s?000/);
    // Client 06/12 : plus de carte « Adoption e-constat » (ni libellé, ni taux 155 / 200).
    expect(screen.queryByText('Adoption e-constat')).not.toBeInTheDocument();
    expect(screen.queryByText('78')).not.toBeInTheDocument();
    // Unité affichée en petit (`.kpi-unit`) : valeur et unité dans deux nœuds.
    expect(screen.getByText('24,5').closest('.kpi')).toHaveTextContent('24,5 j');
  });

  // Retours client 2026-11-22 : heures de sinistralité (données réelles).
  it('heures de sinistralité (24 barres)', async () => {
    const hours = new Array<number>(24).fill(0);
    hours[8] = 5;
    hours[17] = 3;
    mockFetchJson({
      '/api/v1/me': ME,
      '/api/v1/stats/wilayas': WILAYAS,
      '/api/v1/stats/monthly': MONTHLY,
      '/api/v1/stats/summary': { ...SUMMARY, accidentHours: { hours, unknown: 2 } },
    });
    renderWithProviders(<StatsPage />);

    const chart = await screen.findByRole('list', { name: 'Heures de sinistralité' });
    expect(within(chart).getAllByRole('listitem')).toHaveLength(24);
    expect(within(chart).getByLabelText('8 h : 5 dossier(s)')).toBeInTheDocument();
    expect(screen.getByText('2 dossier(s) sans heure d’accident renseignée.')).toBeInTheDocument();
  });

  // Retour client 01/12 : valeur indisponible en texte court atténué (`.kpi-na`), sans unité ni débordement.
  it('affiche « Non disponible » (atténué, sans unité) pour le délai moyen de règlement si aucun recours n’est encore réglé', async () => {
    mockStatsApi({ summary: { ...SUMMARY, avgSettlementDays: null } });
    renderWithProviders(<StatsPage />);

    const kpi = (await screen.findByText('Délai moyen de règlement')).closest('.kpi')!;
    const value = kpi.querySelector('.kpi-value')!;
    expect(value).toHaveClass('kpi-na');
    expect(value).toHaveTextContent(/^Non disponible$/);
    expect(kpi.querySelector('.kpi-unit')).toBeNull();
    expect(kpi.getAttribute('title')).toMatch(/Délai moyen IDA/);
  });

  it('affiche la carte des wilayas (une tuile par code, valeur = mesure "déclarations" par défaut)', async () => {
    mockStatsApi();
    renderWithProviders(<StatsPage />);

    await waitFor(() => expect(screen.getByTitle(/16 · Alger : 120/)).toBeInTheDocument());
    expect(screen.getByTitle(/31 · Oran : 80/)).toBeInTheDocument();
  });

  it('bascule sur la mesure "montants" via les onglets (valeur de la tuile et du classement mis à jour)', async () => {
    mockStatsApi();
    renderWithProviders(<StatsPage />);

    await waitFor(() => expect(screen.getByTitle(/16 · Alger : 120/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole('tab', { name: /montants/i }));

    expect(screen.getByRole('tab', { name: /montants/i })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(screen.getByTitle(/16 · Alger : 5000000/)).toBeInTheDocument());
  });

  it('affiche le classement des zones à forte sinistralité, triées par la mesure active', async () => {
    mockStatsApi();
    renderWithProviders(<StatsPage />);

    const zones = await screen.findByRole('region', { name: 'Zones à forte sinistralité' });
    await waitFor(() => expect(within(zones).getByText('Alger')).toBeInTheDocument());
    const items = within(zones).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Alger');
    expect(items[1]).toHaveTextContent('Oran');
  });

  it("affiche un état vide explicite (pas de crash) si l'API renvoie une liste de wilayas vide", async () => {
    mockStatsApi({ wilayas: [] });
    renderWithProviders(<StatsPage />);

    await waitFor(() => expect(screen.getAllByText(/non encore disponible/i).length).toBeGreaterThan(0));
  });

  it('affiche l’activité mensuelle réelle (Annexes 2 émises, oppositions, recours réglés — RecoursModule)', async () => {
    mockStatsApi();
    renderWithProviders(<StatsPage />);

    await waitFor(() => expect(screen.getByText("Demandes d'indemnisation émises")).toBeInTheDocument());
    expect(screen.getByText('Oppositions')).toBeInTheDocument();
    expect(screen.getByText('Recours réglés')).toBeInTheDocument();
  });

  // Retours client 2026-11-26 : widgets retirés de l'écran (rendu ET requêtes devenues inutiles).
  it('n’affiche plus e-constat vs canaux, barème Art. 14, catégories, délais avant/après IDA ni activité par compagnie', async () => {
    mockStatsApi();
    renderWithProviders(<StatsPage />);

    await waitFor(() => expect(screen.getByText("Demandes d'indemnisation émises")).toBeInTheDocument());
    for (const title of [
      'Adoption du e-constat vs autres canaux',
      'Cas de barème (Art. 14)',
      'Catégories de véhicules',
      'Délais de bout en bout — avant / après IDA',
      'Activité par compagnie',
    ]) {
      expect(screen.queryByText(title)).not.toBeInTheDocument();
    }
    expect(screen.queryByText(/E-constat \(%\)/)).not.toBeInTheDocument();
    // Les widgets conservés restent présents.
    expect(screen.getByRole('region', { name: 'Zones à forte sinistralité' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Heures de sinistralité' })).toBeInTheDocument();

    const requested = vi.mocked(fetch).mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(requested).not.toContain('/api/v1/stats/companies');
    expect(requested).not.toContain('/api/v1/referential/bareme-versions');
    expect(requested).not.toContain('/api/v1/referential/vehicle-categories');
  });

  it('retour client 29/11 : compte Agence, ni carte des wilayas ni zones à forte sinistralité, ni leurs requêtes', async () => {
    const AGENCE: MeResponse = { user: { id: 'u-ag', name: 'Agent', email: 'a@saa.dz' }, role: 'AGENCE', privileges: ['synth'], company: 'SAA', agency: '0444' };
    mockFetchJson({
      '/api/v1/me': AGENCE,
      '/api/v1/stats/wilayas': WILAYAS,
      '/api/v1/stats/monthly': MONTHLY,
      '/api/v1/stats/summary': SUMMARY,
    });
    renderWithProviders(<StatsPage />);

    await waitFor(() => expect(screen.getByText('200')).toBeInTheDocument());
    expect(await screen.findByRole('region', { name: 'Heures de sinistralité' })).toBeInTheDocument();
    expect(screen.queryByText(/Sinistralité par wilaya/)).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Zones à forte sinistralité' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Déclarations' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Année étudiée')).not.toBeInTheDocument();
    expect(screen.queryByTitle(/16 · Alger/)).not.toBeInTheDocument();
    const requested = vi.mocked(fetch).mock.calls.map(([input]) => new URL(String(input)).pathname);
    expect(requested).not.toContain('/api/v1/stats/wilayas');
    expect(requested).not.toContain('/api/v1/referential/wilaya-populations');
  });
});
