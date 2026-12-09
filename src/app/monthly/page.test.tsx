import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { mockFetchRouter, renderWithProviders } from '@/test/render';
import { MeResponse, RecoursItem, SettlementMonthly, SettlementMonthlyAnnexe7, SettlementMonthlyCompany, SettlementMonthlySummary } from '@/lib/types';
import MonthlyPage from './page';

const ME_WITH_SYNTH: MeResponse = {
  user: { id: 'dev-op', name: 'Opérateur Place (dev)', email: 'operateur@finlab.dz' },
  role: 'OPERATEUR_PLACE',
  privileges: ['synth'],
};

const ME_WITHOUT_SYNTH: MeResponse = {
  user: { id: 'dev-auditeur', name: 'Auditeur CSA (dev)', email: 'auditeur@csa.dz' },
  role: 'AUDITEUR_CSA',
  privileges: [],
};

const SUMMARY: SettlementMonthlySummary = {
  period: '2026-10',
  settledCount: 16,
  totalAmount: 1_622_300,
  excludedOppositionCount: 17,
  insertionDeadline: '2026-11-05',
};

const ANNEXE7: SettlementMonthlyAnnexe7 = {
  period: '2026-10',
  pairs: [{ from: 'CASH', to: 'SAA', count: 3, totalAmount: 311_550 }],
};

function company(overrides: Partial<SettlementMonthlyCompany> = {}): SettlementMonthlyCompany {
  return { code: 'CAAT', claimsCount: 12, resolvedCount: 10, totalAmount: 800_000, status: 'EN_COURS', ...overrides };
}

function mockMonthlyApi(me: MeResponse, companies: SettlementMonthlyCompany[], onClose?: (period: string) => SettlementMonthly) {
  mockFetchRouter((pathname) => {
    if (pathname === '/api/v1/me') return me;
    if (/^\/api\/v1\/settlement\/monthly\/[\d-]+\/close$/.test(pathname)) {
      const period = pathname.split('/')[4];
      return onClose ? onClose(period) : undefined;
    }
    if (/^\/api\/v1\/settlement\/monthly\/[\d-]+\/summary$/.test(pathname)) return SUMMARY;
    if (/^\/api\/v1\/settlement\/monthly\/[\d-]+\/annexe7$/.test(pathname)) return ANNEXE7;
    if (/^\/api\/v1\/settlement\/monthly\/[\d-]+$/.test(pathname)) return { period: '2026-10', companies } as SettlementMonthly;
    return undefined;
  });
}

function recours(overrides: Partial<RecoursItem> = {}): RecoursItem {
  return {
    id: 'rec-0000-aaaa-bbbb',
    reference: 'REC-2026-00309',
    claimId: 'claim-1',
    from: 'CASH',
    to: 'SAA',
    state: 'REGLE',
    requestSentAt: '2026-10-01T08:00:00.000Z',
    createdAt: '2026-10-01T08:00:00.000Z',
    amount: 67_950,
    timer: { timerType: 'AUCUN', remainingDays: 0, expired: false },
    ...overrides,
  };
}

/**
 * Variante de `mockMonthlyApi` qui mocke aussi `GET /recours` (filtres
 * REGLE/OPPOSITION) — section additive "Recours du lot" (réutilise
 * RecoursModule plutôt qu'un nouvel endpoint, voir `monthly/page.tsx`).
 */
function mockMonthlyApiWithLot(me: MeResponse, companies: SettlementMonthlyCompany[], regle: RecoursItem[], opposition: RecoursItem[]) {
  mockFetchRouter((pathname, url) => {
    if (pathname === '/api/v1/me') return me;
    if (/^\/api\/v1\/settlement\/monthly\/[\d-]+\/summary$/.test(pathname)) return SUMMARY;
    if (/^\/api\/v1\/settlement\/monthly\/[\d-]+\/annexe7$/.test(pathname)) return ANNEXE7;
    if (/^\/api\/v1\/settlement\/monthly\/[\d-]+$/.test(pathname)) return { period: '2026-10', companies } as SettlementMonthly;
    if (pathname === '/api/v1/recours') {
      const filter = url.searchParams.get('filter');
      const items = filter === 'OPPOSITION' ? opposition : filter === 'REGLE' ? regle : [];
      return { page: 1, total: items.length, items };
    }
    return undefined;
  });
}

/**
 * Écran Cycle mensuel (/monthly, écran 5, Module C §6.5) — clôture PAR
 * COMPAGNIE (`POST /settlement/monthly/:period/close` avec `{company}`),
 * pas un bordereau global pour toute la place (voir HANDOFF.md).
 */
describe('Écran Cycle mensuel (/monthly)', () => {
  /**
   * La période par défaut de l'écran est le mois courant (`currentPeriod()`,
   * horloge réelle) — toutes les fixtures de ce fichier sont datées
   * d'octobre 2026 (même convention que `quarter/page.test.tsx`) : l'horloge
   * est figée en octobre 2026 pour que `currentPeriod()` reste '2026-10',
   * indépendamment de la date réelle d'exécution. Seul `Date` est simulé
   * (les minuteries de `waitFor` restent réelles).
   */
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-15T10:00:00Z') });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // Retour client 2026-11-15 : bordereaux = documents de compagnie ; Annexe 8 réservée aux comptes « Compagnie ».
  it('Bordereaux — compte de compagnie : Annexes 6, 7 et 8 ; rôle de la place : explication, aucun bouton', async () => {
    const CASH: MeResponse = { user: { id: 'u-cash', name: 'Corr CASH', email: 'c@cash.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['synth'], company: 'CASH' };
    mockMonthlyApi(CASH, [company({ code: 'CASH' })]);
    const { unmount } = renderWithProviders(<MonthlyPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Bordereaux' }));
    expect(screen.getByRole('button', { name: /Recours inter-compagnies/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Recours inter-agences/ })).toBeInTheDocument();
    unmount();

    mockMonthlyApi(ME_WITH_SYNTH, [company()]);
    renderWithProviders(<MonthlyPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Bordereaux' }));
    expect(screen.getByText(/le bordereau des recours inter-compagnies est réservé aux comptes de compagnie/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Recours inter-agences|Synthèse mensuelle agence|Recours inter-compagnies/ })).not.toBeInTheDocument();
  });

  // Retour client 2026-11-16 : un compte de type « Agence » n'a pas l'Annexe 8.
  // Retour client 01/12 : ni notes explicatives, ni onglet « Avancement » (frise et indicateurs) ; il arrive sur « Bordereaux ».
  it('compte « Agence » : arrive sur « Bordereaux » (Annexes 6 et 7, pas d’Annexe 8), sans « Avancement » ni notes', async () => {
    const ORAN: MeResponse = { user: { id: 'u-oran', name: 'Agent Oran', email: 'o@cash.dz' }, role: 'AGENCE', privileges: ['synth'], company: 'CASH', agency: 'AG-31-01' };
    mockMonthlyApi(ORAN, [company({ code: 'CASH' })]);
    renderWithProviders(<MonthlyPage />);
    expect(await screen.findByRole('button', { name: /Recours inter-agences/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Bordereaux' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: /Synthèse mensuelle agence/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Recours inter-compagnies/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Avancement' })).not.toBeInTheDocument();
    expect(screen.queryByText('Avancement du lot')).not.toBeInTheDocument();
    expect(screen.queryByText(/Compte de type « Agence »/)).not.toBeInTheDocument();
    expect(screen.queryByText(/établis par le correspondant de votre compagnie/)).not.toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Recours intégrés')).not.toBeInTheDocument());
    expect(screen.queryByText('Échéance de saisie')).not.toBeInTheDocument();
    // Les autres onglets restent accessibles.
    fireEvent.click(screen.getByRole('tab', { name: 'Complétude' }));
    expect(await screen.findByRole('columnheader', { name: 'Recours réglés' })).toBeInTheDocument();
  });

  it('compte « Compagnie » (siège) : garde l’onglet « Avancement » et ses indicateurs', async () => {
    const CASH: MeResponse = { user: { id: 'u-cash', name: 'Corr CASH', email: 'c@cash.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['synth'], company: 'CASH' };
    mockMonthlyApi(CASH, [company({ code: 'CASH' })]);
    renderWithProviders(<MonthlyPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Avancement' }));
    expect(await screen.findByText('Avancement du lot')).toBeInTheDocument();
    expect(await screen.findByText('Recours intégrés')).toBeInTheDocument();
  });

  it('affiche la synthèse mensuelle par compagnie (dossiers, montant, avancement)', async () => {
    mockMonthlyApi(ME_WITH_SYNTH, [company({ code: 'CAAT', claimsCount: 12, totalAmount: 800_000 })]);
    renderWithProviders(<MonthlyPage />);

    await waitFor(() => expect(screen.getAllByAltText('CAAT').length).toBeGreaterThan(0));
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText(/800\s?000/)).toBeInTheDocument();
    expect(screen.getByText('En cours')).toBeInTheDocument();
  });

  it('affiche la référence du bordereau pour une compagnie déjà clôturée (pas de bouton de clôture)', async () => {
    mockMonthlyApi(ME_WITH_SYNTH, [company({ status: 'CLOTURE', bordereauRef: 'BORD-2026-10-CAAT' })]);
    renderWithProviders(<MonthlyPage />);

    await waitFor(() => expect(screen.getByText('Clôturé')).toBeInTheDocument());
    expect(screen.getByText('BORD-2026-10-CAAT')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Générer le bordereau' })).not.toBeInTheDocument();
  });

  it('désactive la clôture par compagnie pour un rôle sans le privilège synth (B.7), raison visible sans survol souris', async () => {
    mockMonthlyApi(ME_WITHOUT_SYNTH, [company({ status: 'EN_COURS' })]);
    renderWithProviders(<MonthlyPage />);

    const generateButton = await screen.findByRole('button', { name: 'Générer le bordereau' });
    expect(generateButton).toBeDisabled();
    // Accessibilité : la raison d'un bouton désactivé doit être un texte visible, jamais seulement un `title`
    // (le message apparaît aussi en bannière de page ; `within` vérifie qu'il est bien répété à côté du bouton).
    expect(within(generateButton.closest('.mo-action-wrap') as HTMLElement).getByText("Vous n'avez pas le privilège requis pour cette action.")).toBeInTheDocument();
  });

  it('clôture une compagnie et affiche le toast de confirmation', async () => {
    mockMonthlyApi(ME_WITH_SYNTH, [company({ code: 'CAAT', status: 'EN_COURS' })], () => ({
      period: '2026-10',
      companies: [company({ code: 'CAAT', status: 'CLOTURE', bordereauRef: 'BORD-2026-10-CAAT' })],
    }));
    renderWithProviders(<MonthlyPage />);

    // Mois en cours : non échu, la clôture n'est pas proposée (back : 409 PERIODE_NON_ECHUE).
    const generateButton = await screen.findByRole('button', { name: 'Générer le bordereau' });
    expect(generateButton).toBeDisabled();
    // Accessibilité : la date à partir de laquelle la clôture devient possible est un texte visible, pas un `title`
    // (porté par le bouton et non par l'avancement du cycle, d'où le `within` sur son conteneur).
    expect(within(generateButton.closest('.mo-action-wrap') as HTMLElement).getByText(/Clôture possible à partir du/)).toBeInTheDocument();
    // Mois échu : clôture possible.
    // Sélecteur de mois de l'application (retour 2026-11-15) : ouvrir, année précédente, septembre 2025.
    fireEvent.click(screen.getByRole('button', { name: /^Période :/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Année précédente' }));
    fireEvent.click(screen.getByRole('button', { name: 'septembre 2025' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Générer le bordereau' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Générer le bordereau' }));

    await waitFor(() => expect(screen.getByText('Bordereau généré.')).toBeInTheDocument());
  });

  it('affiche les KPI de synthèse mensuelle (recours intégrés, montant, exclus, échéance)', async () => {
    mockMonthlyApi(ME_WITH_SYNTH, [company()]);
    renderWithProviders(<MonthlyPage />);

    await waitFor(() => expect(screen.getByText('16')).toBeInTheDocument());
    // Montant en notation compacte (maquette « 1,62 M DA »), montant exact en infobulle.
    expect(screen.getByText(/1,62\s?M/)).toBeInTheDocument();
    expect(screen.getByTitle(/1\s?622\s?300\s?DA/)).toBeInTheDocument();
    expect(screen.getByText('17')).toBeInTheDocument();
  });

  it("affiche la synthèse Annexe 7 par paire créancier/débiteur, sans netting", async () => {
    mockMonthlyApi(ME_WITH_SYNTH, [company()]);
    renderWithProviders(<MonthlyPage />);

    // Écran découpé en onglets (2026-11-02) : « Recours & Annexe 7 » n'est plus affiché par défaut.
    await userEvent.setup().click(await screen.findByRole('tab', { name: 'Recours' }));
    await waitFor(() => expect(screen.getAllByAltText('CASH').length).toBeGreaterThan(0));
    expect(screen.getAllByAltText('SAA').length).toBeGreaterThan(0);
    expect(screen.getByText(/311\s?550/)).toBeInTheDocument();
  });

  /**
   * Téléchargement de l'Annexe 7 (décision Product Owner 2026-10-27) —
   * même principe que les Annexes 2/3/4/5 côté `/exchanges` : requête
   * authentifiée (fetch + Blob), jamais un simple lien.
   */
  it("télécharge l'Annexe 7 en PDF via une requête authentifiée (fetch + Blob)", async () => {
    const saved: { name: string; href: string }[] = [];
    URL.createObjectURL = () => 'blob:http://localhost/annexe-7';
    URL.revokeObjectURL = () => undefined;
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push({ name: this.download, href: this.href });
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      if (url.pathname === '/api/v1/me') return new Response(JSON.stringify(ME_WITH_SYNTH), { status: 200 });
      if (url.pathname === '/api/v1/recours') return new Response(JSON.stringify({ page: 1, total: 0, items: [] }), { status: 200 });
      if (/^\/api\/v1\/settlement\/monthly\/[\d-]+\/summary$/.test(url.pathname)) return new Response(JSON.stringify(SUMMARY), { status: 200 });
      if (/^\/api\/v1\/settlement\/monthly\/[\d-]+\/annexe7\/pdf$/.test(url.pathname)) return new Response(new Blob(['%PDF-1.7'], { type: 'application/pdf' }), { status: 200 });
      if (/^\/api\/v1\/settlement\/monthly\/[\d-]+\/annexe7$/.test(url.pathname)) return new Response(JSON.stringify(ANNEXE7), { status: 200 });
      if (/^\/api\/v1\/settlement\/monthly\/[\d-]+$/.test(url.pathname)) return new Response(JSON.stringify({ period: '2026-10', companies: [company()] }), { status: 200 });
      return new Response(JSON.stringify({ code: 'NOT_FOUND', message: 'Non mocké' }), { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderWithProviders(<MonthlyPage />);

    await userEvent.setup().click(await screen.findByRole('tab', { name: 'Recours' }));
    await waitFor(() => expect(screen.getAllByAltText('CASH').length).toBeGreaterThan(0));
    const button = await screen.findByRole('button', { name: "Télécharger la synthèse mensuelle de l'agence (PDF)" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);

    await waitFor(() => expect(saved.length).toBe(1));
    expect(saved[0].name).toMatch(/^Annexe-7-\d{4}-\d{2}\.pdf$/);
    const call = fetchMock.mock.calls.find(([reqInput]) => String(reqInput).includes('/annexe7/pdf'));
    expect(call).toBeDefined();
    click.mockRestore();
  });

  /**
   * Section additive "Recours du lot" (fidélité à la capture écran 5) —
   * réutilise `GET /recours` (filtres REGLE/OPPOSITION) : un recours réglé
   * CE mois est « Intégré », un recours en opposition est « Exclu »,
   * jamais un ordre du jour ou une ratio fabriqués.
   */
  it('affiche « Recours du lot » : recours réglés du mois (intégrés) et recours en opposition (exclus)', async () => {
    const settled = [recours({ id: 'rec-regle-1', settledAt: '2026-10-05T10:00:00.000Z', amount: 67_950 })];
    const opposed = [recours({ id: 'rec-opp-1', from: 'CAAR', to: 'CASH', state: 'OPPOSITION', amount: 125_000 })];
    mockMonthlyApiWithLot(ME_WITH_SYNTH, [company()], settled, opposed);
    renderWithProviders(<MonthlyPage />);

    await userEvent.setup().click(await screen.findByRole('tab', { name: 'Recours' }));
    await waitFor(() => expect(screen.getByText('Intégré')).toBeInTheDocument());
    expect(screen.getByText('Exclu (opposition)')).toBeInTheDocument();
    expect(screen.getByText(/67\s?950/)).toBeInTheDocument();
    expect(screen.getByText(/125\s?000/)).toBeInTheDocument();
  });

  it("n'intègre pas au lot un recours réglé hors de la période sélectionnée", async () => {
    const settledOtherMonth = [recours({ id: 'rec-aout', settledAt: '2026-08-05T10:00:00.000Z' })];
    mockMonthlyApiWithLot(ME_WITH_SYNTH, [company()], settledOtherMonth, []);
    renderWithProviders(<MonthlyPage />);

    await userEvent.setup().click(await screen.findByRole('tab', { name: 'Recours' }));
    await waitFor(() => expect(screen.getByText('Recours du lot (intégrés et exclus)')).toBeInTheDocument());
    expect(screen.queryByText('Intégré')).not.toBeInTheDocument();
  });

  it('affiche l’avancement du cycle : échéance de saisie et clôture par compagnie (données réelles uniquement)', async () => {
    mockMonthlyApiWithLot(ME_WITH_SYNTH, [company({ code: 'CAAT', status: 'CLOTURE' }), company({ code: 'CAAR', status: 'EN_COURS' })], [], []);
    renderWithProviders(<MonthlyPage />);

    await userEvent.setup().click(await screen.findByRole('tab', { name: 'Avancement' }));
    await waitFor(() => expect(screen.getByText('1/2 compagnie(s) clôturée(s)')).toBeInTheDocument());
    expect(screen.getByText('Saisie des recours réglés du mois')).toBeInTheDocument();
  });
});

/** Retour client « wording » du 28/11 : titre sans tiret, dates JJ/MM/AAAA, aucun article affiché. */
describe('Cycle mensuel : retour wording 28/11', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-15T10:00:00Z') });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('« Recours du lot » : colonnes « Réglé le » et « Inséré le » au format JJ/MM/AAAA', async () => {
    const settled = [recours({ id: 'rec-regle-1', settledAt: '2026-10-05T10:00:00.000Z', createdAt: '2026-10-03T08:00:00.000Z' })];
    mockMonthlyApiWithLot(ME_WITH_SYNTH, [company()], settled, []);
    renderWithProviders(<MonthlyPage />);

    await userEvent.setup().click(await screen.findByRole('tab', { name: /^Recours/ }));
    const row = (await screen.findByText('REC-2026-00309')).closest('tr')!;
    expect(row).toHaveTextContent('05/10/2026');
    expect(row).toHaveTextContent('03/10/2026');
    expect(row.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it('titre « Cycle mensuel d’octobre 2026 », échéances JJ/MM/AAAA, sans tiret cadratin ni article dans la frise', async () => {
    mockMonthlyApiWithLot(ME_WITH_SYNTH, [company({ code: 'CAAT', status: 'CLOTURE', closedAt: '2026-10-10T08:30:00.000Z' })], [], []);
    const { container } = renderWithProviders(<MonthlyPage />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Cycle mensuel d’octobre 2026' })).toBeInTheDocument();
    await userEvent.setup().click(await screen.findByRole('tab', { name: 'Avancement' }));
    await waitFor(() => expect(container.querySelector('.mo-steps')).toHaveTextContent('05/11/2026'));
    const steps = container.querySelector('.mo-steps')!;
    expect(steps.textContent).not.toMatch(/Art\.\s*\d/);
    expect(screen.getAllByText('05/11/2026').length).toBeGreaterThan(0);
    expect(container.querySelector('h1')!.textContent).not.toContain('—');
  });
});
