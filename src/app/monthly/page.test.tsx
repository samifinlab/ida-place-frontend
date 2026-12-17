import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetchRouter, renderWithProviders } from '@/test/render';
import { AgencyView, CompanyListItem, MeResponse, RecoursItem, SettlementMonthly, SettlementMonthlyCompany } from '@/lib/types';
import MonthlyPage from './page';

/**
 * Écran « Synthèse mensuelle » (/monthly, maquette 10/12) : recours réglés du mois filtrables par compagnie et
 * agence, total, synthèse par compagnie (à recevoir / à payer / solde net), clôture par compagnie (place).
 */

const OPERATEUR: MeResponse = { user: { id: 'dev-op', name: 'Opérateur Place (dev)', email: 'operateur@finlab.dz' }, role: 'OPERATEUR_PLACE', privileges: ['synth'] };
const AUDITEUR: MeResponse = { user: { id: 'dev-auditeur', name: 'Auditeur CSA (dev)', email: 'auditeur@csa.dz' }, role: 'AUDITEUR_CSA', privileges: [] };
const CAAT_USER: MeResponse = { user: { id: 'u-caat', name: 'Corr CAAT', email: 'c@caat.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['synth'], company: 'CAAT' };

const COMPANIES: CompanyListItem[] = [
  { id: 'co-caat', code: 'CAAT', name: 'CAAT', color: '#123456', kind: 'PUBLIQUE', status: 'ACTIF' } as unknown as CompanyListItem,
  { id: 'co-saa', code: 'SAA', name: 'SAA', color: '#654321', kind: 'PUBLIQUE', status: 'ACTIF' } as unknown as CompanyListItem,
  { id: 'co-cash', code: 'CASH', name: 'CASH', color: '#aa0000', kind: 'PUBLIQUE', status: 'ACTIF' } as unknown as CompanyListItem,
];

const AGENCIES: AgencyView[] = [
  { id: 'a1', companyId: 'co-caat', code: '220', name: 'Succursale Oran', type: 'AGENCE', status: 'ACTIF' } as unknown as AgencyView,
  { id: 'a2', companyId: 'co-caat', code: '100', name: 'Succursale Alger I', type: 'AGENCE', status: 'ACTIF' } as unknown as AgencyView,
  { id: 'a3', companyId: 'co-saa', code: '2010', name: 'Agence Alger Hydra', type: 'AGENCE', status: 'ACTIF' } as unknown as AgencyView,
];

function recours(overrides: Partial<RecoursItem> = {}): RecoursItem {
  return {
    id: 'rec-1',
    reference: 'REC-2026-00063',
    claimId: 'claim-1',
    from: 'CAAT',
    fromAgency: '220',
    to: 'SAA',
    toAgency: '2010',
    state: 'REGLE',
    requestSentAt: '2026-10-01T08:00:00.000Z',
    createdAt: '2026-10-03T08:00:00.000Z',
    settledAt: '2026-10-05T10:00:00.000Z',
    amount: 27_000,
    timer: { timerType: 'AUCUN', remainingDays: 0, expired: false },
    ...overrides,
  };
}

const SETTLED: RecoursItem[] = [
  recours(),
  recours({ id: 'rec-2', reference: 'REC-2026-00065', fromAgency: '100', toAgency: '2104', amount: 63_000, settledAt: '2026-10-06T10:00:00.000Z' }),
  recours({ id: 'rec-3', reference: 'REC-2026-00067', from: 'SAA', fromAgency: '2010', to: 'CAAT', toAgency: '220', amount: 18_000, settledAt: '2026-10-07T10:00:00.000Z' }),
  recours({ id: 'rec-4', reference: 'REC-2026-00052', to: 'CASH', toAgency: '3012', fromAgency: '100', amount: 50_000, settledAt: '2026-10-08T10:00:00.000Z' }),
  // Réglé en août : hors du mois affiché.
  recours({ id: 'rec-aout', reference: 'REC-2026-00001', amount: 999_000, settledAt: '2026-08-05T10:00:00.000Z' }),
];
const OPPOSED: RecoursItem[] = [recours({ id: 'rec-opp', reference: 'REC-2026-00090', from: 'CASH', fromAgency: '3012', to: 'SAA', toAgency: '2010', state: 'OPPOSITION', settledAt: undefined })];

function closure(overrides: Partial<SettlementMonthlyCompany> = {}): SettlementMonthlyCompany {
  return { code: 'CAAT', claimsCount: 3, resolvedCount: 3, totalAmount: 140_000, status: 'EN_COURS', ...overrides };
}

function mockApi(me: MeResponse, { closures = [closure()], onClose }: { closures?: SettlementMonthlyCompany[]; onClose?: () => SettlementMonthly } = {}) {
  mockFetchRouter((pathname, url) => {
    if (pathname === '/api/v1/me') return me;
    if (pathname === '/api/v1/referential/companies') return { page: 1, total: COMPANIES.length, items: COMPANIES };
    if (pathname === '/api/v1/referential/agencies') {
      const companyId = url.searchParams.get('companyId');
      const items = AGENCIES.filter((a) => !companyId || a.companyId === companyId);
      return { page: 1, total: items.length, items };
    }
    if (pathname === '/api/v1/recours') {
      const items = url.searchParams.get('filter') === 'OPPOSITION' ? OPPOSED : SETTLED;
      return { page: 1, total: items.length, items };
    }
    if (/^\/api\/v1\/settlement\/monthly\/[\d-]+\/close$/.test(pathname)) return onClose ? onClose() : undefined;
    if (/^\/api\/v1\/settlement\/monthly\/[\d-]+$/.test(pathname)) return { period: '2026-10', companies: closures } as SettlementMonthly;
    return undefined;
  });
}

const lotCard = () => screen.getByRole('heading', { name: 'Recours du lot' }).closest('.sheet') as HTMLElement;
const positionsCard = () => screen.getByRole('heading', { name: 'Synthèse par compagnie' }).closest('.sheet') as HTMLElement;
const lotRefs = () => within(lotCard()).queryAllByText(/^REC-2026-\d+$/).map((el) => el.textContent);

describe('Écran « Synthèse mensuelle » (/monthly)', () => {
  // Les fixtures sont datées d'octobre 2026 : seule l'horloge `Date` est figée (les minuteries de `waitFor` restent réelles).
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-15T10:00:00Z') });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('en-tête : titre, toutes les compagnies, mois courant ; agence désactivée tant qu’aucune compagnie n’est choisie', async () => {
    mockApi(OPERATEUR);
    renderWithProviders(<MonthlyPage />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Synthèse mensuelle' })).toBeInTheDocument();
    expect(screen.getByText('Toutes les compagnies · recours réglés du mois')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Période : octobre 2026' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Agence' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Agence' })).toHaveTextContent('Choisissez une compagnie');
  });

  it('recours réglés du mois : agences créancière et débitrice, dates JJ/MM/AAAA, total et indicateurs', async () => {
    mockApi(OPERATEUR);
    renderWithProviders(<MonthlyPage />);

    const row = (await screen.findByText('REC-2026-00063')).closest('tr')!;
    await waitFor(() => expect(row).toHaveTextContent('Succursale Oran'));
    expect(row).toHaveTextContent('CAAT · 220');
    expect(row).toHaveTextContent('Agence Alger Hydra');
    expect(row).toHaveTextContent('SAA · 2010');
    expect(row).toHaveTextContent('03/10/2026');
    expect(row).toHaveTextContent('05/10/2026');
    expect(row.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    // Agence absente du référentiel : son code seul.
    expect((screen.getByText('REC-2026-00065').closest('tr') as HTMLElement).textContent).toContain('SAA · 2104');

    // Le recours réglé en août n'est pas dans le lot d'octobre.
    expect(screen.queryByText('REC-2026-00001')).not.toBeInTheDocument();
    expect(within(lotCard()).getByText('4 recours intégrés · 1 exclu')).toBeInTheDocument();
    expect(lotCard().querySelector('.mo-total')!.textContent).toBe('Total · 4 recours158 000\u00a0DA');
    expect(screen.getByText('Total réglé · 4 recours')).toBeInTheDocument();
    expect(screen.getByText('Exclus (oppositions)').previousElementSibling).toHaveTextContent('1');
  });

  it('filtre Compagnie puis Agence : seuls les recours de cette compagnie (créancière ou débitrice), puis de cette agence', async () => {
    mockApi(OPERATEUR);
    renderWithProviders(<MonthlyPage />);
    await screen.findByText('REC-2026-00063');

    fireEvent.click(screen.getByRole('button', { name: 'Compagnie' }));
    fireEvent.mouseDown(await screen.findByRole('option', { name: /CASH/ }));
    // Compagnie choisie : bascule « À recevoir / À payer » de son point de vue ; CASH n'est que débitrice (00052).
    await waitFor(() => expect(screen.getByText('CASH · recours réglés du mois')).toBeInTheDocument());
    expect(screen.getByRole('tab', { name: /^À recevoir/ })).toHaveAttribute('aria-selected', 'true');
    expect(lotRefs()).toEqual([]);
    fireEvent.click(screen.getByRole('tab', { name: /^À payer/ }));
    expect(lotRefs()).toEqual(['REC-2026-00052']);
    // L'opposition CASH → SAA reste comptée parmi les exclus de CASH.
    expect(within(lotCard()).getByText('1 recours intégrés · 1 exclu')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Effacer : Compagnie' }));
    fireEvent.click(screen.getByRole('button', { name: 'Compagnie' }));
    fireEvent.mouseDown(await screen.findByRole('option', { name: /CAAT/ }));
    await waitFor(() => expect(lotRefs()).toEqual(['REC-2026-00067']));
    fireEvent.click(screen.getByRole('tab', { name: /^À recevoir/ }));
    expect(lotRefs().sort()).toEqual(['REC-2026-00052', 'REC-2026-00063', 'REC-2026-00065']);

    const agency = screen.getByRole('button', { name: 'Agence' });
    await waitFor(() => expect(agency).toBeEnabled());
    fireEvent.click(agency);
    fireEvent.mouseDown(await screen.findByRole('option', { name: 'Succursale Oran · 220' }));
    // Oran est créancière de 00063 et débitrice de 00067.
    await waitFor(() => expect(lotRefs()).toEqual(['REC-2026-00063']));
    expect(screen.getByText('CAAT · Succursale Oran · recours réglés du mois')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /^À payer/ }));
    expect(lotRefs()).toEqual(['REC-2026-00067']);
  });

  it('compte « Compagnie » : pas de filtre Compagnie, ses agences seules ; indicateurs à recevoir / à payer / position nette', async () => {
    mockApi(CAAT_USER);
    renderWithProviders(<MonthlyPage />);
    await screen.findByText('REC-2026-00063');

    expect(screen.queryByRole('button', { name: 'Compagnie' })).not.toBeInTheDocument();
    expect(screen.getByText('À recevoir · 3 recours').parentElement!.textContent).toMatch(/140\s000/);
    expect(screen.getByText('À payer · 1 recours').parentElement!.textContent).toMatch(/18\s000/);
    expect(screen.getByText('Position nette du mois').parentElement!.textContent).toMatch(/\+122\s000/);
    expect(lotCard().querySelector('.mo-total')!.textContent).toMatch(/3 recours.*140\s000\sDA/);

    const agency = screen.getByRole('button', { name: 'Agence' });
    await waitFor(() => expect(agency).toBeEnabled());
    fireEvent.click(agency);
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
    expect(options).toEqual(expect.arrayContaining(['Succursale Oran · 220', 'Succursale Alger I · 100']));
    expect(options.some((o) => o?.includes('Alger Hydra'))).toBe(false);
    fireEvent.mouseDown(screen.getByRole('option', { name: 'Succursale Alger I · 100' }));
    await waitFor(() => expect(lotRefs().sort()).toEqual(['REC-2026-00052', 'REC-2026-00065']));
  });

  it('compte « Agence » : aucun filtre, recours de son agence seulement', async () => {
    mockApi({ ...CAAT_USER, role: 'AGENCE', agency: '220' });
    renderWithProviders(<MonthlyPage />);
    await screen.findByText('REC-2026-00063');

    expect(screen.queryByRole('button', { name: 'Compagnie' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Agence' })).not.toBeInTheDocument();
    expect(lotRefs()).toEqual(['REC-2026-00063']);
    fireEvent.click(screen.getByRole('tab', { name: /^À payer/ }));
    expect(lotRefs()).toEqual(['REC-2026-00067']);
  });

  it('recherche par n° de recours ou nom d’agence, tri par montant', async () => {
    mockApi(OPERATEUR);
    renderWithProviders(<MonthlyPage />);
    await screen.findByText('REC-2026-00063');
    // Tri par défaut : « Réglé le », du plus récent au plus ancien.
    expect(lotRefs()).toEqual(['REC-2026-00052', 'REC-2026-00067', 'REC-2026-00065', 'REC-2026-00063']);

    fireEvent.click(screen.getByRole('button', { name: /^Montant/ }));
    expect(lotRefs()).toEqual(['REC-2026-00065', 'REC-2026-00052', 'REC-2026-00063', 'REC-2026-00067']);
    fireEvent.click(screen.getByRole('button', { name: /^Montant/ }));
    expect(lotRefs()).toEqual(['REC-2026-00067', 'REC-2026-00063', 'REC-2026-00052', 'REC-2026-00065']);

    const search = screen.getByRole('searchbox', { name: 'N° de recours ou agence' });
    await waitFor(() => expect(screen.getByText('REC-2026-00063').closest('tr')).toHaveTextContent('Succursale Oran'));
    fireEvent.change(search, { target: { value: 'alger i' } });
    expect(lotRefs().sort()).toEqual(['REC-2026-00052', 'REC-2026-00065']);
    fireEvent.change(search, { target: { value: '00067' } });
    expect(lotRefs()).toEqual(['REC-2026-00067']);
    // Le total suit les lignes affichées.
    expect(lotCard().querySelector('.mo-total')!.textContent).toMatch(/Total · 1 recours18\s000\sDA/);
  });

  it('synthèse par compagnie, rôle de compagnie : ce que chaque partenaire lui doit, ce qu’elle lui doit, solde net', async () => {
    mockApi(CAAT_USER);
    renderWithProviders(<MonthlyPage />);
    await screen.findByText('REC-2026-00063');

    expect(within(positionsCard()).getByText('Ce que chaque compagnie vous doit et ce que vous lui devez ce mois')).toBeInTheDocument();
    // SAA : CAAT reçoit 27 000 + 63 000, paie 18 000.
    const saa = within(positionsCard()).getByAltText('SAA').closest('tr') as HTMLElement;
    expect(saa.textContent).toMatch(/\+90\s000\sDA/);
    expect(saa.textContent).toMatch(/\u221218\s000\sDA/);
    expect(saa.textContent).toMatch(/\+72\s000\sDA/);
    const cash = within(positionsCard()).getByAltText('CASH').closest('tr') as HTMLElement;
    expect(cash.textContent).toMatch(/\+50\s000\sDA/);
    const total = within(positionsCard()).getByText('Total').closest('tr') as HTMLElement;
    expect(total.textContent).toMatch(/\+140\s000\sDA.*\u221218\s000\sDA.*\+122\s000\sDA/);
    // Clôture : rôle de la place uniquement.
    expect(within(positionsCard()).queryByRole('columnheader', { name: 'Clôture' })).not.toBeInTheDocument();
  });

  it('synthèse par compagnie, place : position de chaque compagnie (créancière : à recevoir, débitrice : à payer)', async () => {
    mockApi(OPERATEUR);
    renderWithProviders(<MonthlyPage />);
    await screen.findByText('REC-2026-00063');

    expect(within(positionsCard()).getByText('Position de chaque compagnie ce mois')).toBeInTheDocument();
    const caat = within(positionsCard()).getByAltText('CAAT').closest('tr') as HTMLElement;
    expect(caat.textContent).toMatch(/\+140\s000\sDA.*\u221218\s000\sDA.*\+122\s000\sDA/);
    const total = within(positionsCard()).getByText('Total').closest('tr') as HTMLElement;
    expect(total.textContent).toMatch(/\+158\s000\sDA.*\u2212158\s000\sDA/);
  });

  it('clôture par compagnie (place) : désactivée avant la fin du mois avec la date visible, puis possible sur un mois échu', async () => {
    mockApi(OPERATEUR, { onClose: () => ({ period: '2026-09', companies: [closure({ status: 'CLOTURE', bordereauRef: 'BORD-2026-09-CAAT' })] }) });
    renderWithProviders(<MonthlyPage />);

    const close = await screen.findByRole('button', { name: 'Clôturer le mois' });
    expect(close).toBeDisabled();
    expect(within(close.closest('.mo-action-wrap') as HTMLElement).getByText('Clôture possible à partir du 01/11/2026')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Mois précédent' }));
    expect(screen.getByRole('button', { name: 'Période : septembre 2026' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Clôturer le mois' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Clôturer le mois' }));
    expect(await screen.findByText('Mois clôturé, bordereau généré.')).toBeInTheDocument();
  });

  it('clôture : compagnie déjà clôturée sans bouton ; sans le privilège synth, bouton désactivé et raison visible', async () => {
    mockApi(AUDITEUR, { closures: [closure({ status: 'CLOTURE', bordereauRef: 'BORD-2026-10-CAAT' }), closure({ code: 'SAA' })] });
    renderWithProviders(<MonthlyPage />);

    const close = await screen.findByRole('button', { name: 'Clôturer le mois' });
    expect(close).toBeDisabled();
    expect(within(close.closest('.mo-action-wrap') as HTMLElement).getByText("Vous n'avez pas le privilège requis pour cette action.")).toBeInTheDocument();
    expect(close.closest('tr')).toContainElement(within(positionsCard()).getByAltText('SAA'));
    const caat = within(positionsCard()).getByAltText('CAAT').closest('tr') as HTMLElement;
    expect(within(caat).getByText('Clôturé')).toHaveAttribute('title', 'BORD-2026-10-CAAT');
  });

  it('mois sans recours réglé : tableau vide, total 0', async () => {
    mockApi(OPERATEUR, { closures: [] });
    renderWithProviders(<MonthlyPage />);
    await screen.findByText('REC-2026-00063');

    // Mois courant : « Mois suivant » désactivé (modèle 16/12) ; septembre n'a aucun recours réglé.
    expect(screen.getByRole('button', { name: 'Mois suivant' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Mois précédent' }));
    await waitFor(() => expect(within(lotCard()).getAllByText('Aucun recours réglé ce mois-ci').length).toBeGreaterThan(0));
    expect(screen.getByText('Total réglé · 0 recours')).toBeInTheDocument();
    expect(within(lotCard()).getByRole('button', { name: 'Télécharger la liste' })).toBeDisabled();
  });
});
