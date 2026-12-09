import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest';
import { mockFetchRequests, mockFetchRouter, renderWithProviders } from '@/test/render';
import { MeResponse, PipelineStepView, PriceGrid, QuarterlyPipeline, SettlementQuarter, SettlementQuarterMatrix, SettlementQuarterSummary } from '@/lib/types';
import { PipelineStepWithAutomation } from '@/components/settlement/PipelineSection';
import QuarterPage from './page';

const ME: MeResponse = {
  user: { id: 'dev-op', name: 'Opérateur Place (dev)', email: 'operateur@finlab.dz' },
  role: 'OPERATEUR_PLACE',
  privileges: [],
};

const QUARTER: SettlementQuarter = {
  quarter: '2026-Q4',
  bordereau: 'BORD-2026-Q4',
  // Convention du back : `from` = créancier (Recours.from). CAAT a 300 k de créances sur SAA et 50 k de dettes envers elle : créancier net de 250 k.
  positions: [{ from: 'CAAT', to: 'SAA', amount: 250_000 }],
  net: [
    { code: 'CAAT', net: 250_000 },
    { code: 'SAA', net: -250_000 },
  ],
  closedAt: undefined,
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

const MATRIX: SettlementQuarterMatrix = {
  quarter: '2026-Q4',
  companies: ['CAAT', 'SAA'],
  cells: [
    { from: 'CAAT', to: 'SAA', amount: 300_000 },
    { from: 'SAA', to: 'CAAT', amount: 50_000 },
  ],
};

const GRID: PriceGrid = {
  version: 'TARIF-2026.01',
  effectiveFrom: '2026-01-01',
  subscription: { label: 'Standard', monthly: 50_000 },
  metrics: [{ metric: 'claims', label: 'Dossiers', unit: 'dossier', includedQuota: 100, unitPrice: 50 }],
};

const STEP_INFO: Array<Pick<PipelineStepView, 'step' | 'label' | 'article' | 'dueDate'>> = [
  { step: 'SAISIE', label: 'Saisie et validation des recours sur la plateforme', article: 'Art. 16', dueDate: '2027-01-08' },
  { step: 'SYNTHESE_ANNEXE_7', label: 'Synthèse mensuelle automatisée (Annexe n°7)', article: 'Art. 16', dueDate: '2027-01-10' },
  { step: 'TRANSMISSION_ANNEXE_8', label: 'Insertion des informations de règlement (Annexe n°8)', article: 'Art. 16-17', dueDate: '2027-01-31' },
  { step: 'SYNTHESE_GLOBALE_REUNION', label: "Synthèse globale trimestrielle et réunion au siège de l'UAR", article: 'Art. 17-18', dueDate: '2027-01-31' },
  { step: 'PV_REGLEMENT', label: 'Signature du PV trimestriel (Annexe n°9) et règlement sous 8 jours', article: 'Art. 18', dueDate: '2027-02-08' },
];

/**
 * Pipeline dont les `doneCount` premières étapes sont faites. Retour client 2026-11-24 : étapes 1 à 3
 * automatiques (réalisées par la plateforme, jamais « en retard ») ; `overdue` ne s'applique qu'à une
 * étape manuelle EN_COURS (4 ou 5), comme côté back.
 */
function pipeline(doneCount: number, overdue = false): QuarterlyPipeline {
  const steps: PipelineStepWithAutomation[] = STEP_INFO.map((s, i) => {
    const automatic = i < 3;
    const done = i < doneCount;
    return {
      ...s,
      status: done ? 'DONE' : i === doneCount ? 'EN_COURS' : 'A_VENIR',
      overdue: i === doneCount && overdue && !automatic,
      automatic,
      ...(done
        ? automatic
          ? { completedAt: `${s.dueDate}T00:00:00.000Z`, completedBy: 'Plateforme (automatique)' }
          : { completedAt: '2027-01-25T09:00:00.000Z', completedBy: 'Opérateur Place (dev)' }
        : automatic
          ? { scheduledFor: s.dueDate }
          : {}),
    };
  });
  return { quarter: '2026-Q4', steps };
}

function mockQuarterApi(grid: PriceGrid = GRID, me: MeResponse = ME) {
  mockFetchRouter((pathname) => {
    if (pathname === '/api/v1/me') return me;
    if (pathname === '/api/v1/settlement/quarter/2026-Q4/pipeline') return pipeline(0);
    if (pathname === '/api/v1/settlement/quarter/2026-Q4/summary') return SUMMARY;
    if (pathname === '/api/v1/settlement/quarter/2026-Q4/matrix') return MATRIX;
    if (pathname === '/api/v1/settlement/quarter/2026-Q4') return QUARTER;
    if (pathname === '/api/v1/pricing/grid') return grid;
    return undefined;
  });
}

/** Même jeu que `QUARTER` mais sans aucune position/position nette — pour vérifier l'état vide honnête du diagramme de flux (jamais un diagramme fabriqué). */
function mockQuarterApiEmptyFlows() {
  mockFetchRouter((pathname) => {
    if (pathname === '/api/v1/me') return ME;
    if (pathname === '/api/v1/settlement/quarter/2026-Q4/pipeline') return pipeline(0);
    if (pathname === '/api/v1/settlement/quarter/2026-Q4/summary') return SUMMARY;
    if (pathname === '/api/v1/settlement/quarter/2026-Q4/matrix') return MATRIX;
    if (pathname === '/api/v1/settlement/quarter/2026-Q4') return { ...QUARTER, positions: [], net: [] };
    if (pathname === '/api/v1/pricing/grid') return GRID;
    return undefined;
  });
}

/**
 * Écran Compensation trimestrielle (/quarter, écran 6, Module D §6.6) — KPI
 * de synthèse (brut/net bilatéral/net multilatéral/réduction/recours
 * compensés/en opposition), positions nettes multilatérales par compagnie,
 * matrice des positions BRUTES (créancier × débiteur, avant tout netting),
 * bordereau de référence.
 */
describe('Écran Compensation trimestrielle (/quarter)', () => {
  /**
   * Le trimestre affiché par défaut est le trimestre COURANT (retour client
   * 2026-11-15) : l'horloge est figée au 15 novembre 2026 pour que ce soit 2026-Q4,
   * celui des jeux de données ci-dessus. Seul `Date` est simulé (les
   * minuteries de `waitFor` restent réelles).
   */
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-15T10:00:00Z') });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('sélectionne par défaut le trimestre en cours, onglets libellés « T » (Trimestre)', async () => {
    mockQuarterApi();
    renderWithProviders(<QuarterPage />);

    await waitFor(() => expect(screen.getByRole('tab', { name: 'T4 2026' })).toHaveAttribute('aria-selected', 'true'));
    expect(screen.getByRole('tab', { name: 'T3 2026' })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('tab', { name: 'T1 2026' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Q\d/ })).toBeNull();
  });

  /**
   * Retours client 2026-11-26 : filtre par année (de 2025 — pas de données
   * antérieures — à l'année en cours), puis les 4 trimestres de l'année
   * choisie ; un trimestre futur reste visible mais non sélectionnable.
   */
  describe('Filtre par année', () => {
    /** Répond pour N'IMPORTE quel trimestre et trace les trimestres demandés. */
    function mockAnyQuarterApi() {
      const requested: string[] = [];
      mockFetchRouter((pathname) => {
        if (pathname === '/api/v1/me') return ME;
        if (pathname === '/api/v1/pricing/grid') return GRID;
        const m = /^\/api\/v1\/settlement\/quarter\/(\d{4}-Q[1-4])(\/\w+)?$/.exec(pathname);
        if (!m) return undefined;
        const [, q, sub] = m;
        if (!sub) requested.push(q);
        if (sub === '/pipeline') return { ...pipeline(0), quarter: q };
        if (sub === '/summary') return { ...SUMMARY, quarter: q };
        if (sub === '/matrix') return { ...MATRIX, quarter: q };
        return sub ? undefined : { ...QUARTER, quarter: q, bordereau: `BORD-${q}` };
      });
      return requested;
    }

    it('propose les années de 2025 à l’année en cours (libellé accessible), l’année en cours par défaut', async () => {
      mockAnyQuarterApi();
      renderWithProviders(<QuarterPage />);

      const select = await screen.findByLabelText('Année');
      expect(select).toHaveValue('2026');
      expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['2026', '2025']);
      // Novembre 2026 : les 4 trimestres de 2026 sont passés ou en cours, tous sélectionnables.
      for (const q of ['T1 2026', 'T2 2026', 'T3 2026', 'T4 2026']) expect(screen.getByRole('tab', { name: q })).toBeEnabled();
    });

    it('un trimestre futur reste visible mais non sélectionnable', async () => {
      vi.setSystemTime(new Date('2026-05-15T10:00:00Z'));
      const requested = mockAnyQuarterApi();
      renderWithProviders(<QuarterPage />);

      await waitFor(() => expect(screen.getByRole('tab', { name: 'T2 2026' })).toHaveAttribute('aria-selected', 'true'));
      expect(screen.getByRole('tab', { name: 'T1 2026' })).toBeEnabled();
      expect(screen.getByRole('tab', { name: 'T3 2026' })).toBeDisabled();
      expect(screen.getByRole('tab', { name: 'T4 2026' })).toBeDisabled();
      expect(screen.getByRole('tab', { name: 'T4 2026' })).toHaveAttribute('title', 'Trimestre à venir : pas encore sélectionnable');
      fireEvent.click(screen.getByRole('tab', { name: 'T4 2026' }));
      expect(screen.getByRole('tab', { name: 'T2 2026' })).toHaveAttribute('aria-selected', 'true');
      expect(requested).not.toContain('2026-Q4');
    });

    it('changer d’année affiche ses 4 trimestres et charge le même trimestre de cette année', async () => {
      const requested = mockAnyQuarterApi();
      renderWithProviders(<QuarterPage />);

      fireEvent.change(await screen.findByLabelText('Année'), { target: { value: '2025' } });

      await waitFor(() => expect(screen.getByRole('tab', { name: 'T4 2025' })).toHaveAttribute('aria-selected', 'true'));
      for (const q of ['T1 2025', 'T2 2025', 'T3 2025']) expect(screen.getByRole('tab', { name: q })).toBeEnabled();
      expect(screen.queryByRole('tab', { name: /2026/ })).toBeNull();
      await waitFor(() => expect(screen.getByText('BORD-2025-Q4')).toBeInTheDocument());
      expect(requested).toContain('2025-Q4');

      fireEvent.click(screen.getByRole('tab', { name: 'T2 2025' }));
      await waitFor(() => expect(screen.getByText('BORD-2025-Q2')).toBeInTheDocument());
      expect(screen.getByLabelText('Année')).toHaveValue('2025');
    });

    it('revenir à l’année en cours ramène au trimestre courant si le même trimestre serait futur', async () => {
      vi.setSystemTime(new Date('2026-05-15T10:00:00Z'));
      mockAnyQuarterApi();
      renderWithProviders(<QuarterPage />);

      const select = await screen.findByLabelText('Année');
      fireEvent.change(select, { target: { value: '2025' } });
      await waitFor(() => expect(screen.getByRole('tab', { name: 'T2 2025' })).toHaveAttribute('aria-selected', 'true'));
      fireEvent.click(screen.getByRole('tab', { name: 'T4 2025' }));
      await waitFor(() => expect(screen.getByRole('tab', { name: 'T4 2025' })).toHaveAttribute('aria-selected', 'true'));

      fireEvent.change(select, { target: { value: '2026' } });
      await waitFor(() => expect(screen.getByRole('tab', { name: 'T2 2026' })).toHaveAttribute('aria-selected', 'true'));
    });
  });

  it('positions nettes en pleine largeur : hors de toute grille, après les KPI, toutes les colonnes', async () => {
    mockQuarterApi();
    renderWithProviders(<QuarterPage />);

    await waitFor(() => expect(screen.getByText('Positions nettes multilatérales')).toBeInTheDocument());
    const card = screen.getByText('Positions nettes multilatérales').closest('.sheet') as HTMLElement;
    expect(card.closest('.grid')).toBeNull();
    // Placée sous la rangée de KPI (et non plus à droite de la carte du trimestre).
    await waitFor(() => expect(document.querySelector('.kpi-row')).not.toBeNull());
    expect(document.querySelector('.kpi-row')!.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const headers = within(card).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual(['Compagnie', 'À recevoir', 'À payer', 'Position']);
    expect(within(card).getByRole('button', { name: 'Télécharger la liste' })).toBeInTheDocument();
  });

  it('retour client 29/11 : plus de carte « Grille tarifaire des règlements », ni de requête de la grille', async () => {
    const asked: string[] = [];
    mockFetchRouter((pathname) => {
      asked.push(pathname);
      if (pathname === '/api/v1/me') return ME;
      if (pathname === '/api/v1/settlement/quarter/2026-Q4/pipeline') return pipeline(0);
      if (pathname === '/api/v1/settlement/quarter/2026-Q4/summary') return SUMMARY;
      if (pathname === '/api/v1/settlement/quarter/2026-Q4/matrix') return MATRIX;
      if (pathname === '/api/v1/settlement/quarter/2026-Q4') return QUARTER;
      if (pathname === '/api/v1/pricing/grid') return GRID;
      return undefined;
    });
    renderWithProviders(<QuarterPage />);

    expect(await screen.findByText('BORD-2026-Q4')).toBeInTheDocument();
    expect(screen.queryByText(/Grille tarifaire/)).toBeNull();
    expect(screen.queryByText(/TARIF-/)).toBeNull();
    expect(asked).not.toContain('/api/v1/pricing/grid');
  });

  it('affiche les KPI de synthèse (brut, net bilatéral, net multilatéral, réduction, recours)', async () => {
    mockQuarterApi();
    renderWithProviders(<QuarterPage />);

    // Montants compacts de la maquette (« 400 k DA »), valeur exacte en infobulle.
    await waitFor(() => expect(screen.getAllByText(/^400\s?k$/).length).toBeGreaterThan(0));
    expect(screen.getByTitle(/400\s?000 DA/)).toBeInTheDocument();
    expect(screen.getByText('37,5 %')).toBeInTheDocument();
    // Les pastilles numérotées de la frise « Avancement du lot » portent aussi des chiffres : on les écarte.
    const kpiText = (n: string) => screen.queryAllByText(n).filter((el) => !el.closest('.qp-dot'));
    expect(kpiText('3')).toHaveLength(1);
    expect(kpiText('1')).toHaveLength(1);
  });

  it('affiche la position nette par compagnie, dans le bon sens (à recevoir / à payer)', async () => {
    mockQuarterApi();
    renderWithProviders(<QuarterPage />);

    await waitFor(() => expect(screen.getAllByText(/250\s?000/).length).toBeGreaterThan(0));
    expect(screen.getAllByText('À recevoir').length).toBeGreaterThan(0);
    expect(screen.getAllByText('À payer').length).toBeGreaterThan(0);
  });

  it('affiche la matrice des positions brutes (créancier × débiteur), distincte des positions nettes', async () => {
    mockQuarterApi();
    renderWithProviders(<QuarterPage />);

    await waitFor(() => expect(screen.getByRole('table', { name: /positions brutes/i })).toBeInTheDocument());
    const matrix = within(screen.getByRole('table', { name: /positions brutes/i }));
    // Cellule CAAT→SAA (et son total de ligne) : 300 k ; cellule SAA→CAAT : 50 k ; montant exact en infobulle.
    expect(matrix.getAllByText('300 k').length).toBeGreaterThan(0);
    expect(matrix.getAllByText('50 k').length).toBeGreaterThan(0);
    expect(matrix.getAllByTitle(/^300\s?000 DA$/).length).toBeGreaterThan(0);
  });

  it('affiche la référence du bordereau trimestriel', async () => {
    mockQuarterApi();
    renderWithProviders(<QuarterPage />);

    await waitFor(() => expect(screen.getByText('BORD-2026-Q4')).toBeInTheDocument());
  });

  // Retour client 01/12 : vue AGENCE, ni « PV de validation-règlement » (réservé aux comptes Compagnie), ni
  // « Bordereau trimestriel » ; vue compagnie inchangée.
  it('retour client 01/12 : compte Agence, ni carte PV de validation-règlement ni carte Bordereau trimestriel', async () => {
    const agence: MeResponse = { user: { id: 'u-ag', name: 'Agence Oran', email: 'a@caat.dz' }, role: 'AGENCE', privileges: [], company: 'CAAT', agency: 'AG-31-01' };
    mockQuarterApi(GRID, agence);
    renderWithProviders(<QuarterPage />);

    await screen.findByText('Positions nettes multilatérales');
    await waitFor(() => expect(screen.getAllByText('CAAT').length).toBeGreaterThan(0));
    expect(screen.queryByText('PV de validation-règlement')).not.toBeInTheDocument();
    expect(screen.queryByText('Bordereau trimestriel')).not.toBeInTheDocument();
    expect(screen.queryByText('BORD-2026-Q4')).not.toBeInTheDocument();
    expect(document.querySelector('.q-bordereau')).toBeNull();
  });

  it('retour client 01/12 : compte Compagnie, cartes PV de validation-règlement et Bordereau trimestriel inchangées', async () => {
    const compagnie: MeResponse = { user: { id: 'u-co', name: 'Corr. CAAT', email: 'c@caat.dz' }, role: 'CORRESPONDANT_IDA', privileges: [], company: 'CAAT' };
    mockQuarterApi(GRID, compagnie);
    renderWithProviders(<QuarterPage />);

    expect(await screen.findByText('PV de validation-règlement')).toBeInTheDocument();
    expect(await screen.findByText('BORD-2026-Q4')).toBeInTheDocument();
    expect(screen.getByText('Bordereau trimestriel')).toBeInTheDocument();
  });

  /**
   * Carte condensée "Trimestre en compensation" (additive, fidélité à la
   * capture écran 6) — étape en cours + échéance réelle de la réunion
   * (`/settlement/quarter/:q/pipeline`, Art. 17-18), jamais une convocation
   * ou un ordre du jour fabriqués (aucune entité de planification côté API).
   */
  it('affiche la carte « Trimestre … — en compensation » : statut, étape en cours et échéance de la réunion (données réelles)', async () => {
    mockQuarterApi();
    renderWithProviders(<QuarterPage />);

    // Retour client 30/11 : titre sans « (en compensation) », l'état reste sur la pastille.
    await waitFor(() => expect(screen.getByText('Trimestre T4 2026')).toBeInTheDocument());
    expect(screen.queryByText(/\(en compensation\)/)).not.toBeInTheDocument();
    expect(screen.getByText('En compensation')).toBeInTheDocument();
    expect(screen.getAllByText('Saisie et validation des recours sur la plateforme').length).toBeGreaterThan(0);
    expect(screen.getAllByText("Synthèse globale trimestrielle et réunion au siège de l'UAR").length).toBeGreaterThan(0);
    // Gap documenté (aucune entité de planification côté API) : ni convocation ni ordre du jour fabriqués.
    expect(screen.queryByText(/Convocation|Ordre du jour/)).not.toBeInTheDocument();
  });

  it('affiche la légende de la carte thermique des positions brutes', async () => {
    mockQuarterApi();
    renderWithProviders(<QuarterPage />);

    await waitFor(() => expect(screen.getByText(/0 → 300\s?000 DA \(échelle racine\)/)).toBeInTheDocument());
  });

  it('propose un export Excel (CSV) des positions nettes multilatérales', async () => {
    mockQuarterApi();
    renderWithProviders(<QuarterPage />);

    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Télécharger la liste' }).length).toBeGreaterThan(0));
  });

  /**
   * Section additive "Flux de règlement entre les N compagnies" (2026-10-18,
   * sous la matrice des positions brutes) — titre dynamique (nombre réel de
   * compagnies de `rawMatrix.companies`, jamais un "5" en dur), bascule
   * Net multilatéral (par défaut, hub-and-spoke) / Bilatéral (pair à pair,
   * une flèche RÉELLE par entrée `data.positions`).
   */
  describe('Flux de règlement entre les compagnies (diagramme additif)', () => {
    it('affiche le titre avec le nombre réel de compagnies (pas une valeur en dur)', async () => {
      mockQuarterApi();
      renderWithProviders(<QuarterPage />);

      await waitFor(() => expect(screen.getByText(/Flux de règlement entre les 2 compagnies/)).toBeInTheDocument());
    });

    it('affiche par défaut le mode "Net multilatéral" : le hub (la place) + un nœud par entrée de `net`', async () => {
      mockQuarterApi();
      renderWithProviders(<QuarterPage />);

      await waitFor(() => expect(screen.getByTestId('flow-hub')).toBeInTheDocument());
      expect(screen.getByTestId('flow-node-CAAT')).toBeInTheDocument();
      expect(screen.getByTestId('flow-node-SAA')).toBeInTheDocument();
      // Mode bilatéral pas encore affiché : aucune flèche pair-à-pair.
      expect(screen.queryByTestId('flow-edge-CAAT-SAA')).not.toBeInTheDocument();
    });

    it('bascule vers "Bilatéral" : affiche une flèche réelle par entrée de `data.positions`, sans hub', async () => {
      mockQuarterApi();
      renderWithProviders(<QuarterPage />);

      await waitFor(() => expect(screen.getByTestId('flow-hub')).toBeInTheDocument());
      fireEvent.click(screen.getByRole('tab', { name: 'Bilatéral' }));

      await waitFor(() => expect(screen.getByTestId('flow-edge-CAAT-SAA')).toBeInTheDocument());
      // La flèche suit le règlement : le débiteur net (SAA) paie le créancier net (CAAT).
      expect(screen.getByTestId('flow-edge-CAAT-SAA')).toHaveAttribute('data-payer', 'SAA');
      expect(screen.getByTestId('flow-edge-CAAT-SAA')).toHaveAttribute('data-payee', 'CAAT');
      // Une seule entrée dans `QUARTER.positions` → une seule flèche, pas de fabrication d'un ordre pair-à-pair pour le hub.
      expect(screen.queryAllByTestId(/^flow-edge-/).length).toBe(QUARTER.positions.length);
      expect(screen.queryByTestId('flow-hub')).not.toBeInTheDocument();
    });

    it("affiche l'état vide honnête (pas de diagramme fabriqué) quand `net`/`positions` sont vides", async () => {
      mockQuarterApiEmptyFlows();
      renderWithProviders(<QuarterPage />);

      await waitFor(() => expect(screen.getByText('BORD-2026-Q4')).toBeInTheDocument());
      expect(screen.queryByTestId('flow-hub')).not.toBeInTheDocument();
      expect(screen.getAllByText('Aucune donnée.').length).toBeGreaterThan(0);

      fireEvent.click(screen.getByRole('tab', { name: 'Bilatéral' }));
      await waitFor(() => expect(screen.queryByTestId(/^flow-edge-/)).not.toBeInTheDocument());
      expect(screen.getAllByText('Aucune donnée.').length).toBeGreaterThan(0);
    });
  });

  /**
   * Section « Avancement du lot » (Diagramme 2, Art. 16-18) — étapes 1-3
   * automatiques (retour client 2026-11-24), étape 4 réalisée à la main
   * (privilège `closeQuarter`), étape 5 dérivée de la clôture trimestrielle.
   */
  describe('Avancement du lot', () => {
    const ME_CLOSE: MeResponse = { ...ME, privileges: ['closeQuarter'] };

    function mockPipelineApi(me: MeResponse, initial: QuarterlyPipeline) {
      let current = initial;
      const completed: string[] = [];
      const fetchMock = mockFetchRequests(({ method, pathname }) => {
        if (method === 'POST' && pathname === '/api/v1/settlement/quarter/2026-Q4/close') {
          completed.push('CLOSE');
          current = pipeline(5);
          return { status: 201, body: { quarter: '2026-Q4', bordereauRef: 'BDX-2026-Q4' } };
        }
        if (pathname === '/api/v1/me') return { body: me };
        if (pathname === '/api/v1/settlement/quarter/2026-Q4/summary') return { body: SUMMARY };
        if (pathname === '/api/v1/settlement/quarter/2026-Q4/matrix') return { body: MATRIX };
        if (pathname === '/api/v1/settlement/quarter/2026-Q4') return { body: QUARTER };
        if (pathname === '/api/v1/pricing/grid') return { body: GRID };
        if (method === 'GET' && pathname === '/api/v1/settlement/quarter/2026-Q4/pipeline') return { body: current };
        const match = /^\/api\/v1\/settlement\/quarter\/2026-Q4\/pipeline\/(\w+)\/complete$/.exec(pathname);
        if (method === 'POST' && match) {
          completed.push(match[1]);
          current = pipeline(current.steps.filter((s) => s.status === 'DONE').length + 1);
          return { status: 201, body: current };
        }
        return undefined;
      });
      const pipelineGets = () => fetchMock.mock.calls.filter(([input, init]) => String(input).endsWith('/pipeline') && (init?.method ?? 'GET') === 'GET').length;
      return { completed, pipelineGets };
    }

    it('affiche les 5 étapes : badge « Automatique » et réalisation par la plateforme sur les étapes 1 à 3', async () => {
      mockPipelineApi(ME, pipeline(1));
      renderWithProviders(<QuarterPage />);

      await waitFor(() => expect(screen.getByTestId('pipeline-step-SAISIE')).toBeInTheDocument());
      const saisie = screen.getByTestId('pipeline-step-SAISIE');
      expect(within(saisie).getByText('Réalisée')).toBeInTheDocument();
      expect(within(saisie).getByText('Automatique')).toBeInTheDocument();
      expect(within(saisie).getByTestId('pipeline-auto-SAISIE')).toHaveTextContent(/^Réalisée automatiquement par la plateforme · 08\/01\/2027 01:00$/); // horodatage à l'heure d'Alger, non tronqué
      expect(within(saisie).queryByText(/Réalisée par/)).not.toBeInTheDocument();
      // Maquette « Avancement du lot » (retour client 2026-11-16) : compteur des étapes réalisées.
      expect(screen.getByText('1 sur 5 étapes réalisées')).toBeInTheDocument();
      const current = screen.getByTestId('pipeline-step-SYNTHESE_ANNEXE_7');
      expect(within(current).getByText('En cours')).toBeInTheDocument();
      expect(within(current).getByTestId('pipeline-auto-SYNTHESE_ANNEXE_7')).toHaveTextContent('Sera réalisée automatiquement le 10/01/2027');
      expect(screen.getAllByText('Automatique')).toHaveLength(3);
      expect(within(screen.getByTestId('pipeline-step-SYNTHESE_GLOBALE_REUNION')).queryByText('Automatique')).not.toBeInTheDocument();
      expect(screen.queryByText('En retard')).not.toBeInTheDocument();
      expect(within(screen.getByTestId('pipeline-step-PV_REGLEMENT')).getByText('À venir')).toBeInTheDocument();
      // Retour client 28/11 : plus de référence d'article affichée sur les étapes.
      expect(within(screen.getByTestId('pipeline-step-PV_REGLEMENT')).queryByText('Art. 18')).not.toBeInTheDocument();
    });

    it('aucune note ni « Marquer comme réalisée » sur une étape automatique EN_COURS, même avec closeQuarter', async () => {
      mockPipelineApi(ME_CLOSE, pipeline(1));
      renderWithProviders(<QuarterPage />);

      await waitFor(() => expect(within(screen.getByTestId('pipeline-step-SYNTHESE_ANNEXE_7')).getByText('En cours')).toBeInTheDocument());
      expect(screen.queryByRole('button', { name: 'Marquer comme réalisée' })).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Note (facultative)')).not.toBeInTheDocument();
    });

    it('l’étape 4 (réunion UAR) reste manuelle : « Marquer comme réalisée » et badge « en retard »', async () => {
      mockPipelineApi(ME_CLOSE, pipeline(3, true));
      renderWithProviders(<QuarterPage />);

      await waitFor(() => expect(screen.getByRole('button', { name: 'Marquer comme réalisée' })).toBeInTheDocument());
      const meeting = screen.getByTestId('pipeline-step-SYNTHESE_GLOBALE_REUNION');
      expect(screen.getAllByRole('button', { name: 'Marquer comme réalisée' })).toHaveLength(1);
      expect(within(meeting).getByRole('button', { name: 'Marquer comme réalisée' })).toBeInTheDocument();
      expect(within(meeting).getByText('En retard')).toBeInTheDocument();
      expect(screen.getAllByText('En retard')).toHaveLength(1);
      expect(within(screen.getByTestId('pipeline-step-TRANSMISSION_ANNEXE_8')).getByTestId('pipeline-auto-TRANSMISSION_ANNEXE_8')).toHaveTextContent(
        'Réalisée automatiquement par la plateforme · 31/01/2027',
      );
    });

    it('masque le bouton sans le privilège closeQuarter', async () => {
      mockPipelineApi(ME, pipeline(3));
      renderWithProviders(<QuarterPage />);

      await waitFor(() => expect(within(screen.getByTestId('pipeline-step-SYNTHESE_GLOBALE_REUNION')).getByText('En cours')).toBeInTheDocument());
      expect(screen.queryByRole('button', { name: 'Marquer comme réalisée' })).not.toBeInTheDocument();
    });

    it("l'étape 5 EN_COURS propose la clôture trimestrielle, pas « Marquer comme réalisée »", async () => {
      mockPipelineApi(ME_CLOSE, pipeline(4));
      renderWithProviders(<QuarterPage />);

      await waitFor(() => expect(within(screen.getByTestId('pipeline-step-PV_REGLEMENT')).getByText('En cours')).toBeInTheDocument());
      expect(screen.queryByRole('button', { name: 'Marquer comme réalisée' })).not.toBeInTheDocument();
      expect(within(screen.getByTestId('pipeline-step-PV_REGLEMENT')).getByText(/réalisée par la clôture de la compensation trimestrielle/)).toBeInTheDocument();
      expect(within(screen.getByTestId('pipeline-step-PV_REGLEMENT')).getByRole('button', { name: 'Clôturer le trimestre' })).toBeInTheDocument();
    });

    it('masque la clôture sans closeQuarter et tant que les étapes 1 à 4 ne sont pas faites', async () => {
      mockPipelineApi(ME, pipeline(4));
      const { unmount } = renderWithProviders(<QuarterPage />);
      await waitFor(() => expect(within(screen.getByTestId('pipeline-step-PV_REGLEMENT')).getByText('En cours')).toBeInTheDocument());
      expect(screen.queryByRole('button', { name: 'Clôturer le trimestre' })).not.toBeInTheDocument();
      unmount();

      mockPipelineApi(ME_CLOSE, pipeline(3));
      renderWithProviders(<QuarterPage />);
      await waitFor(() => expect(screen.getByRole('button', { name: 'Marquer comme réalisée' })).toBeInTheDocument());
      expect(screen.queryByRole('button', { name: 'Clôturer le trimestre' })).not.toBeInTheDocument();
    });

    it('clôture le trimestre après confirmation puis recharge le pipeline', async () => {
      const api = mockPipelineApi(ME_CLOSE, pipeline(4));
      renderWithProviders(<QuarterPage />);

      await waitFor(() => expect(screen.getByRole('button', { name: 'Clôturer le trimestre' })).toBeInTheDocument());
      fireEvent.click(screen.getByRole('button', { name: 'Clôturer le trimestre' }));
      expect(screen.getByRole('dialog', { name: 'Clôture de la compensation trimestrielle' })).toBeInTheDocument();
      expect(api.completed).toEqual([]);
      fireEvent.click(screen.getByRole('button', { name: 'Confirmer la clôture' }));

      await waitFor(() => expect(screen.getByText('Trimestre clôturé.')).toBeInTheDocument());
      expect(api.completed).toEqual(['CLOSE']);
      await waitFor(() => expect(within(screen.getByTestId('pipeline-step-PV_REGLEMENT')).getByText('Réalisée')).toBeInTheDocument());
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it("réalise l'étape 4 EN_COURS puis recharge le pipeline", async () => {
      const api = mockPipelineApi(ME_CLOSE, pipeline(3));
      renderWithProviders(<QuarterPage />);

      await waitFor(() => expect(screen.getByRole('button', { name: 'Marquer comme réalisée' })).toBeInTheDocument());
      const getsBefore = api.pipelineGets();
      fireEvent.change(screen.getByLabelText('Note (facultative)'), { target: { value: 'RAS' } });
      fireEvent.click(screen.getByRole('button', { name: 'Marquer comme réalisée' }));

      await waitFor(() => expect(screen.getByText('Étape marquée comme réalisée.')).toBeInTheDocument());
      expect(api.completed).toEqual(['SYNTHESE_GLOBALE_REUNION']);
      await waitFor(() => expect(api.pipelineGets()).toBeGreaterThan(getsBefore));
      await waitFor(() => expect(within(screen.getByTestId('pipeline-step-SYNTHESE_GLOBALE_REUNION')).getByText('Réalisée')).toBeInTheDocument());
      expect(within(screen.getByTestId('pipeline-step-SYNTHESE_GLOBALE_REUNION')).getByText(/Réalisée par Opérateur Place \(dev\)/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Marquer comme réalisée' })).not.toBeInTheDocument();
    });
  });
});
