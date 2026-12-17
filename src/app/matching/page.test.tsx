import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { mockFetchRouter, renderWithProviders } from '@/test/render';
import { MatchQueueItem, MeResponse } from '@/lib/types';
import MatchingPage from './page';

// Navigation réelle vers la fiche d'un dossier (`router.push`, remplace l'ancien panneau à côté
// de la liste) — surcharge le stub générique de `next/navigation` (vitest.setup.ts) pour exposer
// un espion sur `push` propre à ce fichier de test.
const pushMock = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  usePathname: () => '/matching',
  useRouter: () => ({ push: pushMock, replace: vi.fn(), back: vi.fn() }),
}));

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });
}

function queueItem(i: number, overrides: Partial<MatchQueueItem> = {}): MatchQueueItem {
  return {
    id: `m-${i}`,
    reference: `MAT-261013-${String(i).padStart(3, '0')}`,
    refA: `ECN-${i}`,
    companyA: 'CAAT',
    plateA: `1600${i}`,
    refB: `ECN-${i}`,
    companyB: 'SAA',
    plateB: `3100${i}`,
    score: 100,
    level: 'AUTO',
    status: 'AUTO_CONFIRME',
    econstatShared: true,
    criteria: { econstatPartage: true, plaquesCroisees: true, policeCroisee: true, dateHeure: true, compagniesCroisees: true, gps: true },
    at: new Date().toISOString(),
    divergence: false,
    ...overrides,
  };
}

const COUNTERS = { TOUS: 9, AUTO: 9, A_CONFIRMER: 0, NON_APPARIES: 0 };
const THRESHOLDS = { autoThreshold: 80, confirmThreshold: 50 };

const ME_WITH_MATCH_DECIDE: MeResponse = {
  user: { id: 'dev-op', name: 'Opérateur Place (dev)', email: 'operateur@finlab.dz' },
  role: 'OPERATEUR_PLACE',
  privileges: ['matchDecide'],
};

function mockQueueApi(me: MeResponse, items: MatchQueueItem[]) {
  mockFetchRouter((pathname, url) => {
    if (pathname === '/api/v1/me') return me;
    if (pathname === '/api/v1/matching/queue/counters') return COUNTERS;
    if (pathname === '/api/v1/matching/thresholds') return THRESHOLDS;
    if (pathname === '/api/v1/matching/queue') {
      const page = Number(url.searchParams.get('page') ?? '1');
      const pageSize = Number(url.searchParams.get('pageSize') ?? '6');
      const start = (page - 1) * pageSize;
      return { page, total: items.length, items: items.slice(start, start + pageSize) };
    }
    if (pathname === '/api/v1/recours') return { page: 1, total: 0, items: [] };
    return undefined;
  });
}

/**
 * Écran « File des déclarations reçues » (`/matching`, liste seule depuis la
 * séparation liste/détail du 2026-11-04) — pagination 6/p, onglets avec
 * compteurs, export CSV, et navigation vers la fiche d'un dossier
 * (`/matching/[id]`, testée séparément dans `MatchingDetail.test.tsx`) au
 * clic sur une ligne.
 */
describe('Écran File des déclarations (/matching)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    pushMock.mockClear();
  });

  it('pagine la file à 6 lignes/page (A.5) sur 9 éléments', async () => {
    const items = Array.from({ length: 9 }, (_, i) => queueItem(i + 1));
    mockQueueApi(ME_WITH_MATCH_DECIDE, items);

    renderWithProviders(<MatchingPage />);

    await waitFor(() => expect(screen.getByText('ECN-1')).toBeInTheDocument());
    expect(screen.getByText('ECN-6')).toBeInTheDocument();
    expect(screen.queryByText('ECN-7')).not.toBeInTheDocument();
  });

  // Retour client 01/12 : filtre de statut en liste déroulante (comme « Dossiers »), plus d'onglets ; recherche dans
  // l'en-tête de la liste, à côté de « Télécharger la liste ».
  it('filtre de statut en liste déroulante et recherche dans la même barre de filtres (comme « Dossiers », retour 02/12)', async () => {
    mockQueueApi(ME_WITH_MATCH_DECIDE, [queueItem(1)]);
    renderWithProviders(<MatchingPage />);

    const select = (await screen.findByRole('combobox', { name: 'Statut' })) as HTMLSelectElement;
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Tous', 'Apparié auto', 'À confirmer', 'Non apparié', 'Réglé']);
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    const filters = select.closest('.list-filters') as HTMLElement;
    expect(within(filters).getByRole('searchbox', { name: /Rechercher dans la file/ })).toBeInTheDocument();
    const head = screen.getByText('File des déclarations').closest('.list-card-head') as HTMLElement;
    expect(within(head).queryByRole('searchbox')).not.toBeInTheDocument();
    expect(within(head).getByRole('button', { name: /Télécharger la liste/ })).toBeInTheDocument();
  });

  // Retour client 2026-11-11 : onglet « Réglé » (dossiers dont le recours est réglé), filtre serveur `REGLES`.
  it('filtre « Réglé » : `filter=REGLES` demandé au serveur', async () => {
    const asked: string[] = [];
    mockFetchRouter((pathname, url) => {
      if (pathname === '/api/v1/me') return ME_WITH_MATCH_DECIDE;
      if (pathname === '/api/v1/matching/queue/counters') return { ...COUNTERS, REGLES: 4 };
      if (pathname === '/api/v1/matching/thresholds') return THRESHOLDS;
      if (pathname === '/api/v1/matching/queue') {
        asked.push(url.searchParams.get('filter') ?? '');
        return { page: 1, total: 1, items: [queueItem(1)] };
      }
      if (pathname === '/api/v1/recours') return { page: 1, total: 0, items: [] };
      return undefined;
    });
    renderWithProviders(<MatchingPage />);
    const user = userEvent.setup();

    await user.selectOptions(await screen.findByRole('combobox', { name: 'Statut' }), 'REGLES');
    await waitFor(() => expect(asked).toContain('REGLES'));
    expect((screen.getByRole('combobox', { name: 'Statut' }) as HTMLSelectElement).value).toBe('REGLES');
  });

  /**
   * Export CSV (section additive, "⤓ Excel" de la capture) — doit demander
   * à l'API la file RÉELLEMENT chargée (filtre courant, jusqu'à 100 lignes,
   * le maximum autorisé — SEC-13), jamais des valeurs fabriquées.
   */
  it('exporte un CSV depuis la file réellement chargée pour le filtre courant (pageSize=100)', async () => {
    const items = Array.from({ length: 3 }, (_, i) => queueItem(i + 1));
    mockQueueApi(ME_WITH_MATCH_DECIDE, items);

    let pending: Blob | null = null;
    URL.createObjectURL = (b: Blob) => ((pending = b), 'blob:x');
    URL.revokeObjectURL = () => undefined;
    const clicks: { name: string }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push({ name: this.download });
    });

    renderWithProviders(<MatchingPage />);
    const user = userEvent.setup();

    const exportButton = await screen.findByRole('button', { name: /Télécharger la liste/ });
    await user.click(exportButton);

    await waitFor(() => expect(clicks).toHaveLength(1));
    // Filtre par défaut désormais "A_CONFIRMER" (décision UX : n'afficher que ce qui attend une décision, pas tout).
    expect(clicks[0].name).toBe('file-confrontation-A_CONFIRMER.csv');
    const csv = await readBlob(pending!);
    expect(csv).toContain('ECN-1');
    // Client 16/12 : la référence MAT- n'est plus affichée ni exportée.
    expect(csv).not.toContain('MAT-261013-001');
    expect(csv).toContain('N° Dossier');
    // Client 06/12 : colonne de création juste après les références (« Créé le » depuis le modèle de liste 16/12).
    expect(csv).toMatch(/N° Dossier;Créé le;Partie A/);

    vi.restoreAllMocks();
  });

  /**
   * Pilules d'état : statut API traduit (jamais le code brut `A_CONFIRMER`) ;
   * une ligne sans déclaration B est « Non apparié » (même règle que l'onglet
   * NON_APPARIES côté back : `refB` absent), score = nombre + « / 100 ».
   */
  it("traduit l'état (pilule) et affiche « Non apparié » pour une ligne sans partie B", async () => {
    const appariee = queueItem(1, { status: 'A_CONFIRMER', level: 'MANUEL', score: 60 });
    const seule = queueItem(2, { refB: undefined, companyB: undefined, plateB: undefined, status: 'A_CONFIRMER', level: 'NON', score: 0 });
    mockQueueApi(ME_WITH_MATCH_DECIDE, [appariee, seule]);
    renderWithProviders(<MatchingPage />);

    await waitFor(() => expect(screen.getByText('ECN-1')).toBeInTheDocument());
    const rows = screen.getAllByRole('row');
    expect(rows[1]).toHaveTextContent('À confirmer');
    expect(rows[2]).toHaveTextContent('Non apparié');
    // Partie B toujours affichée : plus de mention « En attente de la déclaration adverse ».
    expect(rows[2]).not.toHaveTextContent('En attente de la déclaration adverse');
    expect(screen.queryByText('A_CONFIRMER')).not.toBeInTheDocument();
  });

  it('affiche en partie B la compagnie désignée par la déclaration A tant que B n’a pas déclaré', async () => {
    const seule = queueItem(2, { refB: undefined, companyB: undefined, plateB: undefined, adverseCompany: 'SAA', status: 'A_CONFIRMER', level: 'NON', score: 0 });
    mockQueueApi(ME_WITH_MATCH_DECIDE, [seule]);
    renderWithProviders(<MatchingPage />);

    await waitFor(() => expect(screen.getByText('ECN-2')).toBeInTheDocument());
    const row = screen.getAllByRole('row')[1];
    expect(row).toHaveTextContent('SAA');
    expect(row).not.toHaveTextContent('En attente de la déclaration adverse');
  });

  /** Colonne « Étape » : l'étape réelle du dossier (recours en opposition) et sa référence, lues depuis `/recours`. */
  it('affiche l’étape du dossier (recours en opposition) et sa référence dans la colonne Étape', async () => {
    const dossier = queueItem(1, { status: 'CONFIRME_MANUEL', claimAId: 'clm-1', claimBId: 'clm-2' });
    const recours = {
      id: 'r-1',
      reference: 'REC-2026-00004',
      claimId: 'clm-1',
      from: 'CAAT',
      to: 'SAA',
      amount: 138500,
      state: 'OPPOSITION',
      requestSentAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      opposition: { raisedAt: new Date().toISOString(), reasonCode: 'NUMERO_CONTRAT_HORS_SERIES', status: 'EN_COURS' },
      timer: { timerType: 'OPPOSITION_ART12', deadlineAt: new Date(Date.now() + 15 * 86400000).toISOString(), remainingDays: 15, expired: false },
    };
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_WITH_MATCH_DECIDE;
      if (pathname === '/api/v1/matching/queue/counters') return { TOUS: 1, AUTO: 0, A_CONFIRMER: 0, NON_APPARIES: 0 };
      if (pathname === '/api/v1/matching/thresholds') return THRESHOLDS;
      if (pathname === '/api/v1/matching/queue') return { page: 1, total: 1, items: [dossier] };
      if (pathname === '/api/v1/recours') return { page: 1, total: 1, items: [recours] };
      return [];
    });
    renderWithProviders(<MatchingPage />);

    expect(await screen.findByText('REC-2026-00004')).toBeInTheDocument();
    expect(screen.getAllByRole('row')[1]).toHaveTextContent('Opposition');
    // Modèle de liste 16/12 : la référence ouvre le recours, sans ouvrir le dossier de la ligne.
    const link = screen.getByRole('link', { name: 'Ouvrir le recours REC-2026-00004' });
    expect(link).toHaveAttribute('href', '/exchanges/r-1');
    // jsdom ne sait pas naviguer : on bloque la navigation du lien, seul compte que la ligne ne réagit pas.
    link.addEventListener('click', (e) => e.preventDefault());
    await userEvent.setup().click(link);
    expect(pushMock).not.toHaveBeenCalled();
  });

  // Retour client 2026-11-10 : un dossier sans partie B dont la commission a tranché (recours
  // clos) ne reste pas « Non apparié » — l'État prend l'état final du recours, comme l'Étape.
  it('un dossier sans partie B dont le recours est réglé affiche « Réglé », plus « Non apparié »', async () => {
    const seule = queueItem(1, { refB: undefined, companyB: undefined, plateB: undefined, status: 'A_CONFIRMER', level: 'NON', score: 0, claimAId: 'clm-1' });
    const enCommission = queueItem(2, { refB: undefined, companyB: undefined, plateB: undefined, status: 'A_CONFIRMER', level: 'NON', score: 0, claimAId: 'clm-2' });
    const base = { from: 'SAA', to: 'CAAT', amount: 151500, requestSentAt: new Date().toISOString(), createdAt: new Date().toISOString() };
    const regle = { ...base, id: 'r-1', reference: 'REC-2026-00012', claimId: 'clm-1', state: 'REGLE', resolution: { kind: 'DECISION_COMMISSION_FAVORABLE', at: new Date().toISOString() } };
    const commission = { ...base, id: 'r-2', reference: 'REC-2026-00013', claimId: 'clm-2', state: 'COMMISSION', commissionAt: new Date().toISOString() };
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_WITH_MATCH_DECIDE;
      if (pathname === '/api/v1/matching/queue/counters') return { TOUS: 2, AUTO: 0, A_CONFIRMER: 0, NON_APPARIES: 1 };
      if (pathname === '/api/v1/matching/thresholds') return THRESHOLDS;
      if (pathname === '/api/v1/matching/queue') return { page: 1, total: 2, items: [seule, enCommission] };
      if (pathname === '/api/v1/recours') return { page: 1, total: 2, items: [regle, commission] };
      return [];
    });
    renderWithProviders(<MatchingPage />);

    expect(await screen.findByText('REC-2026-00012')).toBeInTheDocument();
    const rows = screen.getAllByRole('row');
    expect(rows[1]).toHaveTextContent('Réglé');
    expect(rows[1]).not.toHaveTextContent('Non apparié');
    // Recours encore en commission : toujours sans contrepartie, donc « Non apparié ».
    expect(rows[2]).toHaveTextContent('Non apparié');
  });

  // Retour client 2026-11-05 : la recherche filtrait SEULEMENT la page déjà chargée (en mémoire)
  // — elle doit désormais porter sur l'ensemble de la file, via le paramètre serveur `q`.
  it('la recherche porte sur l’ensemble de la file (paramètre serveur `q`), pas seulement la page affichée', async () => {
    // 9 éléments (2 pages de 6/3) ; seul MAT-261013-007 (dossier ECN-7), sur la 2e page, contient "007".
    const items = Array.from({ length: 9 }, (_, i) => queueItem(i + 1));
    let lastQ: string | null = 'UNSET';
    mockFetchRouter((pathname, url) => {
      if (pathname === '/api/v1/me') return ME_WITH_MATCH_DECIDE;
      if (pathname === '/api/v1/matching/queue/counters') return COUNTERS;
      if (pathname === '/api/v1/matching/thresholds') return THRESHOLDS;
      if (pathname === '/api/v1/matching/queue') {
        lastQ = url.searchParams.get('q');
        const matched = lastQ ? items.filter((it) => it.reference.includes(lastQ!)) : items;
        return { page: 1, total: matched.length, items: matched.slice(0, 6) };
      }
      if (pathname === '/api/v1/recours') return { page: 1, total: 0, items: [] };
      return undefined;
    });
    renderWithProviders(<MatchingPage />);
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByText('ECN-1')).toBeInTheDocument());
    expect(screen.queryByText('ECN-7')).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/recherche/i), '007');

    await waitFor(() => expect(lastQ).toBe('007'));
    expect(await screen.findByText('ECN-7')).toBeInTheDocument();
    expect(screen.queryByText('ECN-1')).not.toBeInTheDocument();
  });

  /** Le clic sur une ligne navigue vers sa fiche dédiée (`/matching/[id]`) — remplace l'ancien panneau à côté de la liste. */
  it('le clic sur une ligne navigue vers /matching/<id>', async () => {
    mockQueueApi(ME_WITH_MATCH_DECIDE, [queueItem(1)]);
    renderWithProviders(<MatchingPage />);
    const user = userEvent.setup();

    const row = await screen.findByText('ECN-1');
    await user.click(row);

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith('/matching/m-1'));
  });
});

/** Retour client « wording » du 28/11 : n° de dossier réel, score masqué sans adverse, dates JJ/MM/AAAA, aucun « — ». */
describe('File des déclarations : retour wording 28/11', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('la colonne « N° dossier » affiche le vrai n° du dossier (partie A), sans la référence MAT- (client 16/12) ; la date dans « Créé le »', async () => {
    const withEconstat = queueItem(1, { refA: 'ECN-SAA-CAAT-0034', at: '2026-11-17T13:37:00Z' });
    const withDos = queueItem(2, { refA: 'DOS-2026-00012' });
    // Donnée ancienne : le back retombe sur l'identifiant technique du dossier, la référence MAT- tient lieu de n°.
    const legacy = queueItem(3, { refA: '0f8fad5b-d9cb-469f-a165-70867728950e' });
    mockQueueApi(ME_WITH_MATCH_DECIDE, [withEconstat, withDos, legacy]);
    renderWithProviders(<MatchingPage />);

    const first = (await screen.findByText('ECN-SAA-CAAT-0034')).closest('td')!;
    expect(first.querySelector('.mt-ref-id')).toHaveTextContent('ECN-SAA-CAAT-0034');
    expect(first).not.toHaveTextContent('ECN-1');
    // Client 06/12 : date et heure (heure d'Alger) dans leur propre colonne, juste après « N° Dossier ».
    expect(first).not.toHaveTextContent('17/11/2026');
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers.slice(0, 2)).toEqual(['N° Dossier', 'Créé le']);
    // Modèle de liste 16/12 : la date, puis l'heure sur sa propre ligne.
    const created = first.nextElementSibling!;
    expect(created.querySelector('.cell-main')).toHaveTextContent('17/11/2026');
    expect(created.querySelector('.cell-sub')).toHaveTextContent('14:37');
    expect(screen.getByText('DOS-2026-00012')).toBeInTheDocument();
    const legacyCell = screen.getAllByText('MAT-261013-003')[0].closest('td')!;
    expect(legacyCell.querySelector('.mt-ref-id')).toHaveTextContent('MAT-261013-003');
    expect(legacyCell).not.toHaveTextContent('0f8fad5b');
  });

  it('client 10/12 : parties A et B au modèle de la synthèse mensuelle (agence, « CODE · agence »), sans agence : la compagnie', async () => {
    const withAgencies = queueItem(1, { agencyA: 'CAAT-001', agencyB: 'SAA-001' });
    const noAgency = queueItem(2);
    mockQueueApi(ME_WITH_MATCH_DECIDE, [withAgencies, noAgency]);
    renderWithProviders(<MatchingPage />);

    await screen.findByText('ECN-1');
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent ?? '');
    const cellsOf = (ref: string) => within(screen.getByText(ref).closest('tr')!).getAllByRole('cell');
    const [a, b] = [headers.findIndex((h) => /Partie A/.test(h)), headers.findIndex((h) => /Partie B/.test(h))];
    const row = cellsOf('ECN-1');
    // Nom d'agence illisible ici (référentiel non servi) : son code tient lieu de nom.
    expect(row[a].querySelector('.list-party .cell-main')).toHaveTextContent('CAAT-001');
    expect(row[a].querySelector('.list-party .cell-sub')).toHaveTextContent('CAAT · CAAT-001');
    expect(row[b].querySelector('.list-party .cell-sub')).toHaveTextContent('SAA · SAA-001');
    // Immatriculation de chaque partie sur la ligne suivante.
    expect(row[a]).toHaveTextContent('16001');
    expect(row[b]).toHaveTextContent('31001');
    const plain = cellsOf('ECN-2');
    expect(plain[a].querySelector('.list-party .cell-sub')?.textContent).toBe('CAAT');
  });

  it('modèle de liste 16/12 : plus de colonne Score, ni jauge ni « / 100 »', async () => {
    const seule = queueItem(1, { refB: undefined, companyB: undefined, plateB: undefined, status: 'A_CONFIRMER', level: 'NON', score: 0 });
    const appariee = queueItem(2, { status: 'A_CONFIRMER', level: 'MANUEL', score: 60 });
    mockQueueApi(ME_WITH_MATCH_DECIDE, [seule, appariee]);
    const { container } = renderWithProviders(<MatchingPage />);

    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(3));
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).not.toContain('Score');
    expect(container.querySelector('table')).not.toHaveTextContent('/ 100');
    expect(container.querySelectorAll('.mt-score-track')).toHaveLength(0);
  });

  it('tri : « Créé le » actif par défaut (récent d’abord), un clic sur « Date accident » trie côté serveur', async () => {
    const asked: { sort: string | null; order: string | null }[] = [];
    mockFetchRouter((pathname, url) => {
      if (pathname === '/api/v1/me') return ME_WITH_MATCH_DECIDE;
      if (pathname === '/api/v1/matching/queue/counters') return COUNTERS;
      if (pathname === '/api/v1/matching/queue') {
        asked.push({ sort: url.searchParams.get('sort'), order: url.searchParams.get('order') });
        return { page: 1, total: 1, items: [queueItem(1)] };
      }
      if (pathname === '/api/v1/recours') return { page: 1, total: 0, items: [] };
      return undefined;
    });
    renderWithProviders(<MatchingPage />);
    const user = userEvent.setup();

    await screen.findByText('ECN-1');
    expect(asked[0]).toEqual({ sort: 'createdAt', order: 'desc' });
    const created = screen.getAllByRole('columnheader').find((h) => h.textContent?.includes('Créé le'))!;
    expect(created).toHaveAttribute('aria-sort', 'descending');

    const accident = screen.getAllByRole('columnheader').find((h) => h.textContent?.includes('Date accident'))!;
    await user.click(within(accident).getByRole('button'));
    await waitFor(() => expect(asked.some((a) => a.sort === 'accidentDate')).toBe(true));
  });

  it('écran représentatif : aucune date AAAA-MM-JJ ni tiret cadratin dans le tableau rendu', async () => {
    const items = [
      queueItem(1, { accidentDateA: '2026-11-05', accidentDateB: '2026-11-05' }),
      queueItem(2, { refB: undefined, companyB: undefined, plateB: undefined, status: 'A_CONFIRMER', level: 'NON', score: 0, plateA: '' }),
    ];
    mockQueueApi(ME_WITH_MATCH_DECIDE, items);
    renderWithProviders(<MatchingPage />);

    const table = (await screen.findByText('ECN-1')).closest('table')!;
    expect(table).toHaveTextContent('05/11/2026');
    expect(table.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(table.textContent).not.toContain('—');
  });
});
