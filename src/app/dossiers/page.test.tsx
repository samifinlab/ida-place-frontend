import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Suspense } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DossierDetail } from '@/components/dossier/DossierDetail';
import { FetchRequest, mockFetchRequests, mockFetchRouter, renderWithProviders } from '@/test/render';
import { ClaimView, MeResponse, Paginated } from '@/lib/types';
import DossierDetailPage from './[id]/page';
import DossiersPage from './page';

// Retour client 2026-11-17 : la fiche d'un dossier est une page (`/dossiers/[id]`) — la liste y navigue
// (`router.push`) et les anciens liens `/dossiers?claim=` y sont redirigés (`router.replace`). Surcharge
// le stub générique de `next/navigation` (vitest.setup.ts) pour exposer des espions propres à ce fichier.
const pushMock = vi.hoisted(() => vi.fn());
const replaceMock = vi.hoisted(() => vi.fn());
const backMock = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  usePathname: () => '/dossiers',
  useRouter: () => ({ push: pushMock, replace: replaceMock, back: backMock }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const ME_CORRESPONDANT: MeResponse = {
  user: { id: 'dev-correspondant', name: 'Correspondant IDA (dev)', email: 'correspondant@caat.dz' },
  role: 'CORRESPONDANT_IDA',
  privileges: ['insert', 'exchange'],
  company: 'CAAT',
};

const ME_COMMISSION: MeResponse = {
  user: { id: 'dev-commission', name: 'Membre commission (dev)', email: 'commission@uar.dz' },
  role: 'MEMBRE_COMMISSION',
  privileges: ['decide', 'sanction'],
};

function claim(overrides: Partial<ClaimView> = {}): ClaimView {
  return {
    id: 'clm-1',
    numEconstat: 'ECO-2026-001',
    company: 'CAAT',
    counterpartyCompany: 'SAA',
    accidentDate: '2026-09-10',
    wilaya: '16',
    estimatedAmount: 180_000,
    state: 'EN_RECOURS',
    createdAt: '2026-09-11T08:00:00.000Z',
    eligibilityVerdict: 'ELIGIBLE_IDA',
    baremeCode: 'B-01',
    responsabiliteDeclareeA: 0,
    responsabiliteDeclareeB: 100,
    ...overrides,
  };
}

function page1(items: ClaimView[]): Paginated<ClaimView> {
  return { page: 1, total: items.length, items };
}

beforeEach(() => {
  pushMock.mockReset();
  replaceMock.mockReset();
  backMock.mockReset();
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.pushState({}, '', '/');
});

/**
 * Écran « Dossiers » (demande utilisateur 2026-11-02) — liste des dossiers (recherche, filtres, tri)
 * pour CORRESPONDANT_IDA et MEMBRE_COMMISSION ; la fiche complète, avec le lecteur de documents
 * (`AttachmentsPanel claimId`, déjà testé isolément), est la page `/dossiers/[id]`.
 */
describe('DossiersPage — liste', () => {
  it('CORRESPONDANT_IDA : liste ses dossiers (sans sélecteur de compagnie) ; un clic ouvre la fiche en page entière', async () => {
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_CORRESPONDANT;
      if (pathname === '/api/v1/claims') return page1([claim()]);
      return undefined;
    });

    renderWithProviders(<DossiersPage />);

    await waitFor(() => expect(screen.getByText('ECO-2026-001')).toBeInTheDocument());
    // Rôle compagnie : pas de sélecteur de compagnie déclarante (SEC-07/21, même garde que /import).
    expect(screen.queryByText('Compagnie déclarante')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('ECO-2026-001'));
    expect(pushMock).toHaveBeenCalledWith('/dossiers/clm-1');
    // Plus de fenêtre au-dessus de la liste.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('client 06/12 : « Date de création » juste après le n° de dossier, avec l’heure (heure d’Alger), triée par défaut (récent d’abord)', async () => {
    const fetchFn = mockFetchRequests((req) => {
      if (req.pathname === '/api/v1/me') return { body: ME_CORRESPONDANT };
      if (req.pathname === '/api/v1/claims') return { body: page1([claim({ agency: 'CAAT-001', counterpartyAgency: 'SAA-001' })]) };
      return undefined;
    });

    renderWithProviders(<DossiersPage />);

    await waitFor(() => expect(screen.getByText('ECO-2026-001')).toBeInTheDocument());
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent ?? '');
    expect(headers[0]).toContain('N° de dossier');
    expect(headers[1]).toContain('Créé le');
    // Client 10/12 : « Date accident » juste après la date de création.
    expect(headers[2]).toContain('Date accident');
    // Client 16/12 : « Partie A » / « Partie B », comme Dossiers IDA et Recours.
    expect(headers[3]).toContain('Partie A');
    expect(headers[4]).toContain('Partie B');
    const first = within(screen.getByText('ECO-2026-001').closest('tr')!).getAllByRole('cell');
    expect(first[3].querySelector('.list-party .cell-sub')).toHaveTextContent('CAAT · CAAT-001');
    expect(first[4].querySelector('.list-party .cell-sub')).toHaveTextContent('SAA · SAA-001');
    // 08:00 UTC = 09:00 à Alger ; la date d'accident garde son format.
    const row = screen.getByText('ECO-2026-001').closest('tr')!;
    const cells = within(row).getAllByRole('cell');
    // Modèle de liste 16/12 : la date, puis l'heure sur sa propre ligne (sans « · »).
    expect(cells[1].querySelector('.cell-main')).toHaveTextContent('11/09/2026');
    expect(cells[1].querySelector('.cell-sub')).toHaveTextContent('09:00');
    expect(row).toHaveTextContent('10/09/2026');
    const listCall = fetchFn.mock.calls.map(([input]) => new URL(String(input))).find((u) => u.pathname === '/api/v1/claims');
    expect(listCall?.searchParams.get('sort')).toBe('createdAt');
    expect(listCall?.searchParams.get('order')).toBe('desc');
  });

  it('ancien lien direct `/dossiers?claim=<id>` : redirigé vers `/dossiers/<id>`', async () => {
    window.history.pushState({}, '', '/dossiers?claim=c-9');
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_COMMISSION;
      if (pathname === '/api/v1/claims') return page1([]);
      if (pathname === '/api/v1/referential/companies') return page1([]);
      return undefined;
    });

    renderWithProviders(<DossiersPage />);

    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/dossiers/c-9'));
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('sans paramètre `claim` : aucune redirection', async () => {
    window.history.pushState({}, '', '/dossiers');
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_CORRESPONDANT;
      if (pathname === '/api/v1/claims') return page1([]);
      return undefined;
    });

    renderWithProviders(<DossiersPage />);

    await waitFor(() => expect(screen.getByText('Aucune donnée.')).toBeInTheDocument());
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('MEMBRE_COMMISSION (rôle place) : voit le sélecteur de compagnie', async () => {
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_COMMISSION;
      if (pathname === '/api/v1/claims') return page1([claim({ id: 'clm-2', numEconstat: 'ECO-2026-002' })]);
      if (pathname === '/api/v1/referential/companies') return page1([]);
      return undefined;
    });

    renderWithProviders(<DossiersPage />);

    await waitFor(() => expect(screen.getByText('ECO-2026-002')).toBeInTheDocument());
    // Rôle place : sélecteur de compagnie déclarante proposé (filtre additif, GET /claims?company=).
    expect(screen.getByText('Compagnie déclarante')).toBeInTheDocument();
    fireEvent.click(screen.getByText('ECO-2026-002'));
    expect(pushMock).toHaveBeenCalledWith('/dossiers/clm-2');
  });

  // Incident 2026-11-09 : `GET /claims` exclut les dossiers annulés ; le filtre « Annulé » envoie `state=ANNULE`.
  it('filtre « Annulé » : interroge `GET /claims?state=ANNULE`', async () => {
    const states: (string | null)[] = [];
    mockFetchRouter((pathname, url) => {
      if (pathname === '/api/v1/me') return ME_COMMISSION;
      if (pathname === '/api/v1/claims') {
        states.push(url.searchParams.get('state'));
        return url.searchParams.get('state') === 'ANNULE' ? page1([claim({ id: 'clm-9', numEconstat: 'ECO-2026-009', state: 'ANNULE' })]) : page1([claim()]);
      }
      if (pathname === '/api/v1/referential/companies') return page1([]);
      return undefined;
    });

    renderWithProviders(<DossiersPage />);

    await waitFor(() => expect(screen.getByText('ECO-2026-001')).toBeInTheDocument());
    expect(states[0]).toBeNull();

    const stateSelect = screen.getAllByRole('combobox')[0] as HTMLSelectElement;
    expect(within(stateSelect).getByRole('option', { name: 'Annulé' })).toBeInTheDocument();
    fireEvent.change(stateSelect, { target: { value: 'ANNULE' } });

    await waitFor(() => expect(screen.getByText('ECO-2026-009')).toBeInTheDocument());
    expect(states).toContain('ANNULE');
    expect(screen.queryByText('ECO-2026-001')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('ECO-2026-009'));
    expect(pushMock).toHaveBeenCalledWith('/dossiers/clm-9');
  });

  it('état de la liste dans l’URL : lu au chargement (page, état, recherche, tri) et réécrit à chaque changement', async () => {
    window.history.pushState({}, '', '/dossiers?page=2&state=EN_RECOURS&q=ECO&sort=accidentDate&order=asc');
    const asked: URLSearchParams[] = [];
    mockFetchRouter((pathname, url) => {
      if (pathname === '/api/v1/me') return ME_CORRESPONDANT;
      if (pathname === '/api/v1/claims') {
        asked.push(url.searchParams);
        return { page: 2, total: 8, items: [claim()] };
      }
      return undefined;
    });

    renderWithProviders(<DossiersPage />);

    await waitFor(() => expect(screen.getByText('ECO-2026-001')).toBeInTheDocument());
    expect(Object.fromEntries(asked[0])).toMatchObject({ page: '2', state: 'EN_RECOURS', q: 'ECO', sort: 'accidentDate', order: 'asc' });
    expect(screen.getByDisplayValue('ECO')).toBeInTheDocument();
    // URL déjà à jour : aucune réécriture.
    expect(replaceMock).not.toHaveBeenCalled();

    const stateSelect = screen.getAllByRole('combobox')[0] as HTMLSelectElement;
    fireEvent.change(stateSelect, { target: { value: 'REGLE' } });
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/dossiers?state=REGLE&q=ECO&sort=accidentDate&order=asc', { scroll: false }));

    // Ouvrir une fiche mémorise la liste : la fiche saura y revenir.
    fireEvent.click(await screen.findByText('ECO-2026-001'));
    expect(pushMock).toHaveBeenCalledWith('/dossiers/clm-1');
    expect(JSON.parse(window.sessionStorage.getItem('ida-place:dossiers-list') ?? '{}')).toEqual({ query: 'state=REGLE&q=ECO&sort=accidentDate&order=asc', openedId: 'clm-1' });
  });

  it('état vide : aucun dossier pour la page courante', async () => {
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_CORRESPONDANT;
      if (pathname === '/api/v1/claims') return page1([]);
      return undefined;
    });

    renderWithProviders(<DossiersPage />);

    await waitFor(() => expect(screen.getByText('Aucune donnée.')).toBeInTheDocument());
  });
});

/**
 * Retour client 24/11 (convention IDA : confrontation par les agences) — filtre par agence
 * (`GET /claims?agency=CODE`, `NONE` = dossiers sans agence), lien direct depuis « Mes agences ».
 */
describe('DossiersPage — filtre par agence', () => {
  const ME_SUPERVISION: MeResponse = {
    user: { id: 'u-corr', name: 'Correspondant CAAT', email: 'c@caat.dz' },
    role: 'CORRESPONDANT_IDA',
    privileges: ['accountCreate', 'refedit', 'synth'],
    company: 'CAAT',
  };
  const ME_AGENCE: MeResponse = {
    user: { id: 'u-ag', name: 'Agent Oran', email: 'a@caat.dz' },
    role: 'AGENCE',
    privileges: ['matchDecide', 'exchange', 'insert', 'import', 'remind'],
    company: 'CAAT',
    agency: 'AG-31-01',
  };
  const COMPANIES = { page: 1, total: 2, items: [{ id: 'co-caat', code: 'CAAT', name: 'CAAT', status: 'ACTIF' }, { id: 'co-saa', code: 'SAA', name: 'SAA', status: 'ACTIF' }] };
  const AGENCIES = {
    page: 1,
    total: 2,
    items: [
      { id: 'ag-1', companyId: 'co-caat', code: 'AG-31-01', name: 'CAAT Oran Centre', type: 'AG', status: 'ACTIF' },
      { id: 'ag-2', companyId: 'co-saa', code: 'AG-19-01', name: 'SAA Sétif', type: 'AG', status: 'ACTIF' },
    ],
  };

  it('supervision : `?agency=` de l’URL transmis à `GET /claims` ; filtre « Sans agence » ; ni saisie ni import', async () => {
    window.history.pushState({}, '', '/dossiers?agency=AG-31-01');
    const asked: URLSearchParams[] = [];
    mockFetchRouter((pathname, url) => {
      if (pathname === '/api/v1/me') return ME_SUPERVISION;
      if (pathname === '/api/v1/claims') {
        asked.push(url.searchParams);
        return page1([claim()]);
      }
      if (pathname === '/api/v1/referential/companies') return COMPANIES;
      if (pathname === '/api/v1/referential/agencies') return AGENCIES;
      return undefined;
    });

    renderWithProviders(<DossiersPage />);

    await waitFor(() => expect(screen.getByText('ECO-2026-001')).toBeInTheDocument());
    expect(asked[0].get('agency')).toBe('AG-31-01');
    // Rôle de compagnie : jamais de paramètre `company` (imposé par le jeton).
    expect(asked[0].get('company')).toBeNull();

    const agencySelect = screen.getByRole('combobox', { name: 'Agence' }) as HTMLSelectElement;
    await waitFor(() => expect(within(agencySelect).getByRole('option', { name: 'AG-31-01 · CAAT Oran Centre' })).toBeInTheDocument());
    expect(agencySelect.value).toBe('AG-31-01');
    // Agences de SA compagnie seulement.
    expect(within(agencySelect).queryByRole('option', { name: /SAA Sétif/ })).not.toBeInTheDocument();

    fireEvent.change(agencySelect, { target: { value: 'NONE' } });
    await waitFor(() => expect(asked.at(-1)?.get('agency')).toBe('NONE'));
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith('/dossiers?agency=NONE', { scroll: false }));

    // Correspondant (supervision) : lecture seule — privilèges `import`/`insert` absents.
    expect(screen.queryByRole('button', { name: /Saisir un dossier/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Importer/ })).not.toBeInTheDocument();
  });

  it('place : agences de la compagnie choisie, `company` et `agency` envoyés ensemble', async () => {
    window.history.pushState({}, '', '/dossiers?company=SAA&agency=AG-19-01');
    const asked: URLSearchParams[] = [];
    mockFetchRouter((pathname, url) => {
      if (pathname === '/api/v1/me') return ME_COMMISSION;
      if (pathname === '/api/v1/claims') {
        asked.push(url.searchParams);
        return page1([claim()]);
      }
      if (pathname === '/api/v1/referential/companies') return COMPANIES;
      if (pathname === '/api/v1/referential/agencies') return AGENCIES;
      return undefined;
    });

    renderWithProviders(<DossiersPage />);

    await waitFor(() => expect(screen.getByText('ECO-2026-001')).toBeInTheDocument());
    expect(Object.fromEntries(asked[0])).toMatchObject({ company: 'SAA', agency: 'AG-19-01' });
    const agencySelect = screen.getByRole('combobox', { name: 'Agence' });
    await waitFor(() => expect(within(agencySelect).getByRole('option', { name: 'AG-19-01 · SAA Sétif' })).toBeInTheDocument());
    expect(within(agencySelect).queryByRole('option', { name: /CAAT Oran/ })).not.toBeInTheDocument();
  });

  it('compte AGENCE : pas de filtre par agence, aucun paramètre `agency` même venu de l’URL', async () => {
    window.history.pushState({}, '', '/dossiers?agency=AG-19-01');
    const asked: URLSearchParams[] = [];
    mockFetchRouter((pathname, url) => {
      if (pathname === '/api/v1/me') return ME_AGENCE;
      if (pathname === '/api/v1/claims') {
        asked.push(url.searchParams);
        return page1([claim()]);
      }
      return undefined;
    });

    renderWithProviders(<DossiersPage />);

    await waitFor(() => expect(screen.getByText('ECO-2026-001')).toBeInTheDocument());
    expect(asked.every((p) => p.get('agency') === null)).toBe(true);
    expect(screen.queryByRole('combobox', { name: 'Agence' })).not.toBeInTheDocument();
    // Opérationnel : saisie et import proposés (privilège `import`).
    expect(screen.getByRole('link', { name: /Importer/ })).toBeInTheDocument();
  });
});

/** Routeur d'une fiche : `GET /me`, `GET /claims/:id`, historique vide, pièces et colonnes. */
function routeDetail(me: MeResponse, c: ClaimView, docs: unknown[] = []) {
  mockFetchRouter((pathname, url) => {
    if (pathname === '/api/v1/me') return me;
    if (pathname === `/api/v1/claims/${c.id}`) return c;
    if (pathname === `/api/v1/claims/${c.id}/rectifications`) return [];
    if (pathname === '/api/v1/claims/import/columns/v2') return [];
    if (pathname === '/api/v1/documents' && url.searchParams.get('claimId') === c.id) return docs;
    return undefined;
  });
}

// Retours client 2026-11-22 : « Annuler le dossier » depuis la liste, une seule personne, motif obligatoire.
describe('DossiersPage — annulation directe', () => {
  const ME_OPERATEUR: MeResponse = { user: { id: 'u-op', name: 'Opérateur A', email: 'op@finlab.dz' }, role: 'OPERATEUR_PLACE', privileges: ['cancelPropose'] };

  it('opérateur de place : bouton « Annuler » par ligne (pas sur un dossier déjà annulé), motif exigé, envoi direct', async () => {
    const requests: FetchRequest[] = [];
    mockFetchRequests((req) => {
      requests.push(req);
      if (req.pathname === '/api/v1/me') return { body: ME_OPERATEUR };
      if (req.pathname === '/api/v1/claims') return { body: page1([claim(), claim({ id: 'clm-2', numEconstat: 'ECO-2026-002', state: 'ANNULE' })]) };
      if (req.pathname === '/api/v1/cancellations/direct' && req.method === 'POST') return { status: 201, body: { id: 'req-d', status: 'APPLIQUEE' } };
      return undefined;
    });
    renderWithProviders(
      <Suspense fallback={null}>
        <DossiersPage />
      </Suspense>,
    );
    const button = await screen.findByRole('button', { name: 'Annuler le dossier ECO-2026-001' });
    expect(screen.queryByRole('button', { name: 'Annuler le dossier ECO-2026-002' })).not.toBeInTheDocument();
    fireEvent.click(button);
    expect(pushMock).not.toHaveBeenCalled(); // le clic n'ouvre pas la fiche

    const dialog = await screen.findByRole('dialog', { name: 'Annuler le dossier' });
    expect(within(dialog).getByText(/ECO-2026-001 et ses recours en cours seront annulés immédiatement/)).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Annuler le dossier' });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Motif de l’annulation'), { target: { value: 'Dossier saisi deux fois' } });
    fireEvent.click(confirm);

    await waitFor(() => expect(requests.some((r) => r.pathname === '/api/v1/cancellations/direct')).toBe(true));
    const sent = requests.find((r) => r.pathname === '/api/v1/cancellations/direct')!;
    expect(sent.body).toEqual({ claimId: 'clm-1', motif: 'Dossier saisi deux fois' });
    expect(await screen.findByText('Dossier annulé.')).toBeInTheDocument();
  });

  it('correspondant de compagnie : aucun bouton « Annuler »', async () => {
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_CORRESPONDANT;
      if (pathname === '/api/v1/claims') return page1([claim()]);
      return undefined;
    });
    renderWithProviders(
      <Suspense fallback={null}>
        <DossiersPage />
      </Suspense>,
    );
    await screen.findByText('ECO-2026-001');
    expect(screen.queryByRole('button', { name: /Annuler le dossier/ })).not.toBeInTheDocument();
  });
});

describe('Fiche dossier — page `/dossiers/[id]`', () => {
  it('route : lit l’identifiant de l’URL et affiche la fiche (h1 unique = n° e-constat, retour à la liste)', async () => {
    routeDetail(ME_CORRESPONDANT, claim());
    const params = Promise.resolve({ id: 'clm-1' });
    await act(async () => {
      renderWithProviders(
        <Suspense fallback={null}>
          <DossierDetailPage params={params} />
        </Suspense>,
      );
    });

    expect(await screen.findByRole('heading', { level: 1, name: 'ECO-2026-001' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Retour aux dossiers' })).toHaveAttribute('href', '/dossiers');
    // Une carte = un titre h2 (maquette).
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Parties et responsabilité', 'Accident', 'Historique des versions', 'Éligibilité IDA', 'Pièces de preuve']);
  });

  it('en-tête : libellé, pastilles état / éligibilité, création et canal, montants estimé → expertisé et écart', async () => {
    routeDetail(ME_CORRESPONDANT, claim({ estimatedAmount: 158_000, expertAmount: 151_500, canalDeclaration: 'IMPORT', createdAt: '2026-11-12T09:00:00.000Z' }));
    renderWithProviders(<DossierDetail id="clm-1" />);

    const head = (await screen.findByRole('heading', { level: 1, name: 'ECO-2026-001' })).closest('section') as HTMLElement;
    expect(within(head).getByText('Dossier · N° de dossier')).toBeInTheDocument();
    expect(within(head).getByText('En recours')).toHaveClass('tag', 'warn');
    expect(within(head).getByText('Éligible IDA')).toHaveClass('tag', 'ok');
    expect(within(head).getByText(/^Créé le 12\/11\/2026 · Canal de déclaration : Import fichier$/)).toBeInTheDocument();
    expect(within(head).getByText(/^158\s000 DA$/)).toBeInTheDocument();
    expect(within(head).getByText(/^151\s500 DA$/)).toBeInTheDocument();
    expect(within(head).getByText('Montant retenu pour le recours')).toBeInTheDocument();
    // Écart signé (−6 500 DA) et pourcentage par rapport à l'estimation (−4,1 %).
    expect(within(head).getByText(/^−6\s500 DA$/)).toBeInTheDocument();
    expect(within(head).getByText(/^−4,1\s%\spar rapport à l’estimation$/)).toBeInTheDocument();
    // La compagnie déclarante (insert) peut rectifier : bouton dans la carte d'en-tête.
    expect(within(head).getByRole('button', { name: 'Rectifier' })).toBeInTheDocument();
  });

  it('montant expertisé absent : « Non renseigné » et pas d’écart calculé', async () => {
    routeDetail(ME_CORRESPONDANT, claim({ expertAmount: undefined }));
    renderWithProviders(<DossierDetail id="clm-1" />);

    const head = (await screen.findByRole('heading', { level: 1, name: 'ECO-2026-001' })).closest('section') as HTMLElement;
    // Retour 26/11 : sans écart calculable, le bloc « Écart » n'est plus affiché. Retour 28/11 : la valeur absente
    // d'une fiche se lit « Non renseigné », jamais un tiret cadratin.
    expect(head.textContent).not.toContain('—');
    expect(within(head).getByText(/^(Non renseigné|—)$/)).toBeInTheDocument();
    expect(within(head).queryByText(/par rapport à l’estimation/)).not.toBeInTheDocument();
    expect(within(head).queryByText('Montant retenu pour le recours')).not.toBeInTheDocument();
  });

  it('retour 26/11 — montant estimé absent (0 renvoyé par l’API) : ni « 0 DA », ni écart, seul le montant réclamé', async () => {
    routeDetail(ME_CORRESPONDANT, claim({ estimatedAmount: 0, expertAmount: 150000 }));
    renderWithProviders(<DossierDetail id="clm-1" />);
    const head = (await screen.findByRole('heading', { level: 1, name: 'ECO-2026-001' })).closest('section') as HTMLElement;
    expect(within(head).queryByText('0 DA')).not.toBeInTheDocument();
    expect(within(head).queryByText('Écart réclamé / estimé')).not.toBeInTheDocument();
    expect(within(head).getByText('Montant retenu pour le recours')).toBeInTheDocument();
  });

  it('n° e-constat vide : repli sur la plaque de l’assuré déclarant, surtitre « Dossier · Plaque »', async () => {
    routeDetail(ME_CORRESPONDANT, claim({ numEconstat: '', plateA: '16-984-761' }));
    renderWithProviders(<DossierDetail id="clm-1" />);
    expect(await screen.findByRole('heading', { level: 1, name: '16-984-761' })).toBeInTheDocument();
    expect(screen.getByText('Dossier · Immatriculation')).toBeInTheDocument();
    expect(screen.queryByText('Dossier · N° de dossier')).not.toBeInTheDocument();
  });

  it('« Retour aux dossiers » : fiche ouverte depuis la liste → retour en arrière dans l’historique (liste intacte)', async () => {
    window.sessionStorage.setItem('ida-place:dossiers-list', JSON.stringify({ query: 'state=REGLE&page=3', openedId: 'clm-1' }));
    routeDetail(ME_CORRESPONDANT, claim());
    renderWithProviders(<DossierDetail id="clm-1" />);

    const back = await screen.findByRole('link', { name: 'Retour aux dossiers' });
    await waitFor(() => expect(back).toHaveAttribute('href', '/dossiers?state=REGLE&page=3'));
    fireEvent.click(back);
    expect(backMock).toHaveBeenCalledTimes(1);
  });

  it('« Retour aux dossiers » : fiche ouverte autrement (lien, URL) → lien vers la liste avec ses derniers paramètres', async () => {
    window.sessionStorage.setItem('ida-place:dossiers-list', JSON.stringify({ query: 'q=ECO' }));
    routeDetail(ME_CORRESPONDANT, claim());
    renderWithProviders(<DossierDetail id="clm-1" />);

    const back = await screen.findByRole('link', { name: 'Retour aux dossiers' });
    await waitFor(() => expect(back).toHaveAttribute('href', '/dossiers?q=ECO'));
    // jsdom ne navigue pas : la navigation native du lien est neutralisée, seul compte l'appel (ou non) à `router.back()`.
    back.addEventListener('click', (e) => e.preventDefault());
    fireEvent.click(back);
    expect(backMock).not.toHaveBeenCalled();
  });

  it('identifiant mal formé (`/dossiers/abc`, 400) : « dossier introuvable », sans « Réessayer »', async () => {
    mockFetchRequests((req) => {
      if (req.pathname === '/api/v1/me') return { body: ME_CORRESPONDANT };
      if (req.pathname === '/api/v1/claims/abc') return { status: 400, body: { code: 'VALIDATION', message: 'Validation failed (uuid is expected)' } };
      if (req.pathname === '/api/v1/claims/abc/rectifications') return { status: 400, body: { code: 'VALIDATION', message: 'x' } };
      return undefined;
    });
    renderWithProviders(<DossierDetail id="abc" />);
    expect(await screen.findByText('Ce dossier est introuvable ou ne vous est pas accessible.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Réessayer' })).not.toBeInTheDocument();
  });

  it('erreur serveur (500) : message générique avec « Réessayer »', async () => {
    mockFetchRequests((req) => {
      if (req.pathname === '/api/v1/me') return { body: ME_CORRESPONDANT };
      if (req.pathname === '/api/v1/claims/clm-1') return { status: 500, body: { code: 'INTERNAL', message: 'x' } };
      return undefined;
    });
    renderWithProviders(<DossierDetail id="clm-1" />);
    expect(await screen.findByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
    expect(screen.queryByText('Ce dossier est introuvable ou ne vous est pas accessible.')).not.toBeInTheDocument();
  });

  it('parties, accident et éligibilité : tableau Assuré déclarant / Tiers, grille de l’accident, barème Art. 14', async () => {
    routeDetail(
      ME_CORRESPONDANT,
      claim({
        plateA: '16-984-761',
        plateB: '16-677-917',
        policeA: 'POL-CAAT-1121',
        policeB: 'POL-SAA-2121',
        assureIdentite: 'Mustapha Bouhired',
        circonstancesB: [4, 9],
        vehicleCategoryA: 'VP',
        commune: 'Birkhadem',
        accidentTime: '08:45',
        territoire: 'ALGERIE',
        nombreVehicules: 2,
        dommagesCorporelsDeclares: false,
        constatAmiableSigneDeuxParties: true,
        eligibilityReasons: ['R1', 'R2'],
      }),
    );
    renderWithProviders(<DossierDetail id="clm-1" />);

    const parties = await screen.findByRole('region', { name: 'Parties et responsabilité' });
    const table = within(parties).getByRole('table');
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Assuré déclarant', 'Tiers']);
    const row = (label: string) => within(table).getByRole('rowheader', { name: label }).closest('tr') as HTMLElement;
    expect(within(row('Compagnie')).getByText('CAAT')).toBeInTheDocument();
    expect(within(row('Compagnie')).getByText('SAA')).toBeInTheDocument();
    expect(within(row('Identité')).getByText('Mustapha Bouhired')).toBeInTheDocument();
    expect(within(row('Immatriculation')).getByText('16-984-761')).toHaveClass('mono');
    expect(within(row('N° police')).getByText('POL-SAA-2121')).toBeInTheDocument();
    expect(within(row('Catégorie véhicule')).getByText('VP')).toBeInTheDocument();
    expect(within(row('Circonstances')).getByText('4, 9')).toBeInTheDocument();
    expect(within(row('Responsabilité déclarée')).getByText('0 %')).toBeInTheDocument();
    expect(within(row('Responsabilité déclarée')).getByText('100 %')).toBeInTheDocument();

    const accident = screen.getByRole('region', { name: 'Accident' });
    for (const [label, value] of [
      ['Date de l’accident', '10/09/2026'],
      ['Heure de l’accident', '08:45'],
      ['Commune', 'Birkhadem'],
      ['Wilaya', '16'],
      ['Territoire', 'Algérie'],
      ['Nombre de véhicules', '2'],
      ['Dommages corporels déclarés', 'Non'],
      ['Constat amiable signé par les deux parties', 'Oui'],
    ]) {
      expect(within(accident).getByText(label).nextElementSibling).toHaveTextContent(value);
    }

    const eligibility = screen.getByRole('region', { name: 'Éligibilité IDA' });
    expect(within(eligibility).getByText('Éligible IDA')).toHaveClass('tag', 'ok');
    // Retours 23/11 : motifs en liste numérotée (texte inconnu du moteur : affiché tel quel).
    const reasons = within(eligibility).getByRole('list', { name: 'Motifs' });
    expect(within(reasons).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['1R1', '2R2']);
    expect(within(eligibility).getByText('Code de barème').nextElementSibling).toHaveTextContent('B-01');
  });

  it('retours 23/11 — éligibilité Hors IDA : encadré « N motifs », titres et explications, pièces en étiquettes, barème non applicable, sans article (retour 28/11)', async () => {
    routeDetail(
      ME_CORRESPONDANT,
      claim({
        eligibilityVerdict: 'HORS_IDA',
        baremeCode: undefined,
        eligibilityReasons: [
          'Nature des dommages (corporels/matériels) non renseignée — Art. 3',
          'Date de demande de recours absente ou invalide — Art. 19',
          'Pièce(s) obligatoire(s) manquante(s) : CONSTAT_AMIABLE, CARTE_GRISE, PERMIS_CONDUIRE, ATTESTATION_ASSURANCE — Art. 13',
          'Constat amiable non signé par les deux parties — Art. 13',
          'Territoire = TUNISIE (attendu : ALGERIE) — Art. 3',
        ],
      }),
    );
    renderWithProviders(<DossierDetail id="clm-1" />);

    const eligibility = await screen.findByRole('region', { name: 'Éligibilité IDA' });
    expect(within(eligibility).getByRole('note')).toHaveTextContent('5 motifs Hors IDA');
    const items = within(within(eligibility).getByRole('list', { name: 'Motifs' })).getAllByRole('listitem', { name: undefined });
    const top = items.filter((li) => li.parentElement?.classList.contains('dd-elig-list'));
    expect(top).toHaveLength(5);
    expect(top[0]).toHaveTextContent('Nature des dommages non renseignée');
    // Retour client 28/11 : le motif stocké « … — Art. 3 » s'affiche sans l'article.
    for (const li of top) expect(li.textContent).not.toMatch(/Art\.\s*\d|—/);
    expect(top[0]).toHaveTextContent("Préciser s'il s'agit de dommages corporels ou matériels.");
    expect(top[1]).toHaveTextContent('La date est requise pour calculer les délais.');
    expect(within(top[2]).getByText('Pièces obligatoires manquantes')).toBeInTheDocument();
    for (const piece of ['Constat amiable', 'Carte grise', 'Permis de conduire', "Attestation d'assurance"]) expect(within(top[2]).getByText(piece)).toBeInTheDocument();
    expect(top[2]).not.toHaveTextContent('CARTE_GRISE');
    expect(top[3]).toHaveTextContent('Les deux signatures sont nécessaires.');
    // Motif non reconnu : texte du moteur, sans l'article.
    expect(within(top[4]).getByText('Territoire = TUNISIE (attendu : ALGERIE)')).toBeInTheDocument();
    expect(within(eligibility).getByText('Non applicable hors IDA')).toBeInTheDocument();
  });

  it('retour client 01/12 — dossier entre deux agences de la même compagnie : dossier IDA ordinaire, sans badge « Hors recours, même compagnie »', async () => {
    routeDetail(ME_CORRESPONDANT, claim({ company: 'CAAT', counterpartyCompany: 'CAAT', eligibilityVerdict: 'ELIGIBLE_IDA', eligibilityReasons: [] }));
    renderWithProviders(<DossierDetail id="clm-1" />);

    const eligibility = await screen.findByRole('region', { name: 'Éligibilité IDA' });
    expect(within(eligibility).getByText('Éligible IDA')).toHaveClass('tag', 'ok');
    expect(screen.queryByText('Hors recours, même compagnie')).not.toBeInTheDocument();
  });

  it('pièces de preuve : carte dédiée avec le lecteur de documents', async () => {
    routeDetail(ME_CORRESPONDANT, claim());
    renderWithProviders(<DossierDetail id="clm-1" />);

    const evidence = await screen.findByRole('region', { name: 'Pièces de preuve' });
    expect(within(evidence).getByText('Constat, PV, photos…')).toBeInTheDocument();
    await waitFor(() => expect(within(evidence).getByText('Aucune pièce jointe.')).toBeInTheDocument());
  });

  // Retour client 2026-11-11 : un correspondant CAAT ouvrant un dossier déclaré par la SAA voyait
  // « Une erreur est survenue » (pièces réservées à la compagnie déclarante, 404 côté back).
  it('avis expert 30/11 : partie adverse désignée : constat en lecture seule, barème, taux et montants « Non communiqué », ni dépôt ni rectification', async () => {
    const c = claim({
      id: 'clm-saa',
      numEconstat: 'ECN-SAA-0021',
      company: 'SAA',
      counterpartyCompany: 'CAAT',
      estimatedAmount: undefined,
      expertAmount: undefined,
      responsabiliteDeclareeA: undefined,
      withheld: ['baremeCode', 'vehicleCategoryA', 'vehicleCategoryB', 'responsabiliteDeclareeA', 'responsabiliteDeclareeB', 'estimatedAmount', 'expertAmount', 'dateDemandeRecours', 'eligibilityReasons'],
    });
    let documentsAsked = false;
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_CORRESPONDANT;
      if (pathname === '/api/v1/claims/clm-saa') return c;
      if (pathname === '/api/v1/claims/clm-saa/rectifications') return [];
      if (pathname === '/api/v1/documents') {
        documentsAsked = true;
        return [{ id: 'd-c', filename: 'constat-saa.pdf', contentType: 'application/pdf', sizeBytes: 2048, uploadedBy: 'u@saa.dz', uploadedAt: '2026-09-12T00:00:00.000Z', url: 'https://storage.example/d-c', category: 'CONSTAT_AMIABLE' }];
      }
      return undefined;
    });

    renderWithProviders(<DossierDetail id="clm-saa" />);

    const evidence = await screen.findByRole('region', { name: 'Pièces de preuve' });
    expect(within(evidence).getByText(/Vous voyez le constat amiable/)).toBeInTheDocument();
    await waitFor(() => expect(within(evidence).getByText('constat-saa.pdf')).toBeInTheDocument());
    expect(documentsAsked).toBe(true);
    expect(screen.queryByRole('button', { name: 'Déposer la pièce' })).not.toBeInTheDocument();
    // L'adverse ne rectifie pas le dossier d'une autre compagnie.
    expect(screen.queryByRole('button', { name: 'Rectifier' })).not.toBeInTheDocument();
    expect(screen.getAllByText('Non communiqué').length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText(/Vous êtes la partie adverse de ce dossier/)).toBeInTheDocument();
  });

  it('une compagnie tierce (ni déclarante ni désignée) : pièces annoncées comme réservées, sans appel', async () => {
    const c = claim({ id: 'clm-x', numEconstat: 'ECN-X-0001', company: 'SAA', counterpartyCompany: 'CASH' });
    let documentsAsked = false;
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_CORRESPONDANT;
      if (pathname === '/api/v1/claims/clm-x') return c;
      if (pathname === '/api/v1/claims/clm-x/rectifications') return [];
      if (pathname === '/api/v1/documents') documentsAsked = true;
      return undefined;
    });
    renderWithProviders(<DossierDetail id="clm-x" />);
    const evidence = await screen.findByRole('region', { name: 'Pièces de preuve' });
    expect(within(evidence).getByText(/réservées à la compagnie qui l’a déclaré/)).toBeInTheDocument();
    expect(documentsAsked).toBe(false);
  });

  it("MEMBRE_COMMISSION (rôle place) : liste les pièces jointes d'un dossier, sans formulaire de dépôt", async () => {
    routeDetail(ME_COMMISSION, claim({ id: 'clm-2', numEconstat: 'ECO-2026-002' }), [
      { id: 'd-1', filename: 'constat.pdf', contentType: 'application/pdf', sizeBytes: 2048, uploadedBy: 'u@caat.dz', uploadedAt: '2026-09-12T00:00:00.000Z', url: 'https://storage.example/d-1', category: 'CONSTAT_AMIABLE' },
    ]);

    renderWithProviders(<DossierDetail id="clm-2" />);

    await waitFor(() => expect(screen.getByText('constat.pdf')).toBeInTheDocument());
    // Rôle sans privilège 'insert' : lecture seule, pas de formulaire de dépôt.
    expect(screen.queryByRole('button', { name: 'Déposer la pièce' })).not.toBeInTheDocument();
  });

  it('affiche la note de masquage quand le dossier est partiellement masqué (SEC-26)', async () => {
    routeDetail(ME_CORRESPONDANT, claim({ masked: true, plateA: '••••', policeA: '••••' }));
    renderWithProviders(<DossierDetail id="clm-1" />);
    expect(await screen.findByText(/restent masquées/)).toBeInTheDocument();
  });

  it('dossier annulé : bandeau d’annulation (motif, fiche de décision, quatre yeux) en tête de page', async () => {
    routeDetail(
      ME_COMMISSION,
      claim({
        id: 'clm-9',
        numEconstat: 'ECO-2026-009',
        state: 'ANNULE',
        cancellation: { motif: 'DOUBLON_IMPORT', decisionRef: 'INC-2026-11-09-01', requestId: 'req-1', proposedBy: 'Opérateur A', approvedBy: 'Admin UAR B', at: '2026-11-09T10:00:00.000Z' },
      }),
    );
    renderWithProviders(<DossierDetail id="clm-9" />);

    expect(await screen.findByText(/Dossier annulé : il reste consultable/)).toBeInTheDocument();
    expect(screen.getByText(/Doublon d’import/)).toBeInTheDocument();
    expect(screen.getByText('INC-2026-11-09-01')).toBeInTheDocument();
    expect(screen.getByText(/Opérateur A/)).toBeInTheDocument();
    expect(screen.getByText(/Admin UAR B/)).toBeInTheDocument();
    expect(screen.getByText('Annulé')).toHaveClass('tag', 'ko');
  });

  it('dossier introuvable (404) : message dédié, retour à la liste', async () => {
    mockFetchRouter((pathname) => (pathname === '/api/v1/me' ? ME_CORRESPONDANT : undefined));
    renderWithProviders(<DossierDetail id="inconnu" />);
    expect(await screen.findByText('Ce dossier est introuvable ou ne vous est pas accessible.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Retour aux dossiers' })).toHaveAttribute('href', '/dossiers');
  });

  // Retour client 2026-11-16 : agences du dossier (codes agence des Annexes 7/8) — ligne « Agence » du tableau des parties.
  it('agences : la déclarante choisit son agence gestionnaire (PATCH), l’agence adverse reste en lecture', async () => {
    const c = claim({ counterpartyAgency: 'AG-19-01' });
    const patches: FetchRequest[] = [];
    mockFetchRequests((req) => {
      if (req.pathname === '/api/v1/me') return { body: ME_CORRESPONDANT };
      if (req.pathname === '/api/v1/claims/clm-1' && req.method === 'GET') return { body: c };
      if (req.pathname === '/api/v1/claims/clm-1/rectifications') return { body: [] };
      if (req.pathname === '/api/v1/claims/clm-1/agences') {
        patches.push(req);
        return { body: { ...c, agency: 'AG-31-01' } };
      }
      if (req.pathname === '/api/v1/documents') return { body: [] };
      if (req.pathname === '/api/v1/referential/companies') return { body: { page: 1, total: 1, items: [{ id: 'co-caat', code: 'CAAT', name: 'CAAT' }] } };
      if (req.pathname === '/api/v1/referential/agencies') {
        return { body: { page: 1, total: 1, items: [{ id: 'ag-1', companyId: 'co-caat', code: 'AG-31-01', name: 'CAAT Oran Centre', type: 'AG', status: 'ACTIF' }] } };
      }
      return undefined;
    });

    renderWithProviders(<DossierDetail id="clm-1" />);
    const parties = await screen.findByRole('region', { name: 'Parties et responsabilité' });
    const agencyRow = within(parties).getByRole('rowheader', { name: 'Agence' }).closest('tr') as HTMLElement;
    const select = await within(agencyRow).findByRole('combobox', { name: 'Agence gestionnaire' });
    await within(agencyRow).findByRole('option', { name: 'AG-31-01 · CAAT Oran Centre' });
    fireEvent.change(select, { target: { value: 'AG-31-01' } });
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toMatchObject({ method: 'PATCH', body: { agency: 'AG-31-01' } });
    expect(within(agencyRow).getByText('AG-19-01')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Agence de la partie adverse' })).not.toBeInTheDocument();
  });

  it('agences : un compte « Agence » ne peut pas reprendre un dossier rattaché à une autre agence (lecture seule)', async () => {
    routeDetail({ ...ME_CORRESPONDANT, agency: 'AG-31-01' }, claim({ agency: 'DG-01' }));
    renderWithProviders(<DossierDetail id="clm-1" />);
    await waitFor(() => expect(screen.getByText('DG-01')).toBeInTheDocument());
    expect(screen.queryByRole('combobox', { name: 'Agence gestionnaire' })).not.toBeInTheDocument();
  });
});

// Avis expert 06/12 (validé par le client) : demande classée sans suite par la Commission — dossier « Clos sans suite ».
describe('Fiche dossier — « Clos sans suite » (avis expert 06/12)', () => {
  it('pastille neutre, montant réclamé « non dû », affaire, motif, PV signé téléchargeable', async () => {
    const requests: FetchRequest[] = [];
    const c = claim({
      state: 'CLOS_SANS_SUITE',
      expertAmount: 90_000,
      classementsCommission: [
        {
          recoursId: 'r-1',
          recoursReference: 'REC-2026-00012',
          side: 'A',
          from: 'CAAT',
          to: 'SAA',
          amount: 90_000,
          caseId: 'case-1',
          caseReference: 'CSC-2026-004',
          motif: 'Recours en double emploi',
          validatedBy: 'Membre 2',
          validatedAt: '2026-11-20T09:30:00.000Z',
          pvRef: 'PV-CSC-2026-004',
        },
      ],
    });
    mockFetchRequests((req) => {
      requests.push(req);
      if (req.pathname === '/api/v1/me') return { body: ME_CORRESPONDANT };
      if (req.pathname === `/api/v1/claims/${c.id}`) return { body: c };
      if (req.pathname === `/api/v1/claims/${c.id}/rectifications`) return { body: [] };
      if (req.pathname === '/api/v1/claims/import/columns/v2') return { body: [] };
      if (req.pathname === '/api/v1/documents') return { body: [] };
      if (req.pathname === '/api/v1/commission/cases/case-1/pv.pdf') return { body: '%PDF-1.4' };
      return undefined;
    });
    renderWithProviders(<DossierDetail id="clm-1" />);

    const head = (await screen.findByRole('heading', { level: 1, name: 'ECO-2026-001' })).closest('section') as HTMLElement;
    expect(within(head).getByText('Clos sans suite')).toHaveClass('tag', 'a');
    expect(within(head).getByText('Non dû : demande classée sans suite par la Commission')).toBeInTheDocument();
    const card = screen.getByRole('heading', { level: 2, name: 'Classé sans suite par la Commission' }).closest('section') as HTMLElement;
    expect(within(card).getByText('CSC-2026-004')).toBeInTheDocument();
    expect(within(card).getByText('Recours en double emploi')).toBeInTheDocument();
    expect(within(card).getByText('PV-CSC-2026-004')).toBeInTheDocument();
    expect(within(card).getByText('non dû')).toBeInTheDocument();
    expect(within(card).getByText(/Seule la Commission peut rouvrir l’affaire/)).toBeInTheDocument();
    fireEvent.click(within(card).getByRole('button', { name: 'Télécharger le PV de classement (PDF)' }));
    await waitFor(() => expect(requests.some((r) => r.pathname === '/api/v1/commission/cases/case-1/pv.pdf')).toBe(true));
  });

  it('liste : « Clos sans suite » proposé dans le filtre par état', async () => {
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_CORRESPONDANT;
      if (pathname === '/api/v1/claims') return page1([claim({ state: 'CLOS_SANS_SUITE' })]);
      return undefined;
    });
    renderWithProviders(<DossiersPage />);
    expect((await screen.findAllByText('Clos sans suite')).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('option').some((o) => o.textContent === 'Clos sans suite')).toBe(true);
  });
});
