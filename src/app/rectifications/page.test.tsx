import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClaimColumnDef, MeResponse, RectificationItem } from '@/lib/types';
import { FetchRequest, mockFetchRequests, renderWithProviders } from '@/test/render';
import RectificationsPage from './page';

/**
 * Retours client 30/11 — écran « Rectifications » : toutes les demandes (`GET /rectifications`), filtre
 * par statut envoyé au serveur (`filter`), recherche par n° de dossier (`q`), ligne cliquable vers la
 * page de détail, plus d'encadré d'explication ni de « à accepter (adverse) » dans le titre.
 */

const pushMock = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  usePathname: () => '/rectifications',
  useRouter: () => ({ push: pushMock, replace: vi.fn(), back: vi.fn() }),
}));

const AGENCE: MeResponse = {
  user: { id: 'u-ag', name: 'Agent SAA', email: 'ag@saa.dz' },
  role: 'AGENCE',
  privileges: ['exchange', 'insert'],
  company: 'SAA',
  agency: 'AG-16-01',
};
const OPERATEUR: MeResponse = {
  user: { id: 'u-op', name: 'Opérateur', email: 'op@uar.dz' },
  role: 'OPERATEUR_PLACE',
  privileges: ['decide'],
};

const COLUMNS: ClaimColumnDef[] = [
  {
    index: 30,
    key: 'montantExpertise',
    label: 'Montant expertisé',
    group: 'IDENTIFICATION',
    type: 'number',
  },
];

const RECEIVED: RectificationItem = {
  id: 'rev-recue',
  claimId: 'clm-1',
  claimRef: 'ECO-2026-001',
  requesterCompany: 'CAAT',
  requestedForCompany: 'CAAT',
  adverseCompany: 'SAA',
  direction: 'RECUE',
  status: 'A_ACCEPTER_ADVERSE',
  changes: [
    {
      field: 'montantExpertise',
      category: 'C3b',
      before: 100000,
      after: 150000,
    },
  ],
  motif: 'RAPPORT_EXPERTISE',
  requestedBy: 'Agent CAAT',
  requestedByRole: 'AGENCE',
  requestedAt: '2026-11-29T10:00:00.000Z',
  adverseDeadline: '2026-12-15T10:00:00.000Z',
  canDecide: true,
};

const SENT: RectificationItem = {
  ...RECEIVED,
  id: 'rev-envoyee',
  claimId: 'clm-2',
  claimRef: 'ECO-2026-002',
  requesterCompany: 'SAA',
  requestedForCompany: 'SAA',
  adverseCompany: 'CASH',
  direction: 'ENVOYEE',
  status: 'APPLIQUEE',
  canDecide: false,
};

function mockApi(me: MeResponse, items: RectificationItem[] = [RECEIVED, SENT], counts?: Record<string, number>) {
  const requests: FetchRequest[] = [];
  mockFetchRequests((req) => {
    requests.push(req);
    if (req.pathname === '/api/v1/me') return { body: me };
    if (req.pathname === '/api/v1/claims/import/columns/v2') return { body: COLUMNS };
    if (req.pathname === '/api/v1/rectifications')
      return {
        body: { page: 1, pageSize: 6, total: items.length, items, counts },
      };
    return undefined;
  });
  return requests;
}

const listCalls = (requests: FetchRequest[]) => requests.filter((r) => r.pathname === '/api/v1/rectifications');

describe('Rectifications : liste', () => {
  beforeEach(() => {
    pushMock.mockReset();
    window.sessionStorage.clear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('titre « Rectifications », sans encadré d’explication ni « à accepter (adverse) »', async () => {
    mockApi(AGENCE);
    renderWithProviders(<RectificationsPage />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Rectifications' })).toBeInTheDocument();
    await screen.findByRole('link', { name: /ECO-2026-001/ });
    expect(screen.queryByText(/à accepter/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/le silence au-delà/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('colonnes : dossier, sens, compagnie de l’autre partie, changements, motif, statut, échéance, date', async () => {
    mockApi(AGENCE);
    renderWithProviders(<RectificationsPage />);
    const headers = (await screen.findAllByRole('columnheader')).map((h) => h.textContent);
    expect(headers).toEqual(['Dossier', 'Sens', 'Compagnie', 'Changements', 'Motif', 'Statut', 'Échéance', 'Créée le']);

    const received = (await screen.findByRole('link', { name: /ECO-2026-001/ })).closest('tr') as HTMLElement;
    expect(within(received).getByText('Reçue')).toBeInTheDocument();
    expect(within(received).getByText('CAAT')).toBeInTheDocument();
    expect(within(received).getByText('Montant expertisé')).toBeInTheDocument();
    expect(within(received).getByText('En attente de l’adverse')).toBeInTheDocument();
    expect(within(received).getByText('15/12/2026', { exact: false })).toBeInTheDocument();

    const sent = screen.getByRole('link', { name: /ECO-2026-002/ }).closest('tr') as HTMLElement;
    expect(within(sent).getByText('Envoyée')).toBeInTheDocument();
    // Demande envoyée : la compagnie affichée est l'adverse.
    expect(within(sent).getByText('CASH')).toBeInTheDocument();
    expect(within(sent).getByText('Appliquée')).toBeInTheDocument();
  });

  it('filtres Toutes, Envoyées, Reçues, Acceptées, Refusées : le paramètre `filter` est envoyé au serveur', async () => {
    const requests = mockApi(AGENCE, [RECEIVED, SENT], {
      TOUTES: 2,
      ENVOYEES: 1,
      RECUES: 1,
      ACCEPTEES: 1,
      REFUSEES: 0,
    });
    renderWithProviders(<RectificationsPage />);
    const user = userEvent.setup();

    const tablist = await screen.findByRole('tablist', {
      name: 'Filtrer les demandes par statut',
    });
    expect(
      within(tablist)
        .getAllByRole('tab')
        .map((tab) => tab.firstChild?.textContent),
    ).toEqual(['Toutes', 'Envoyées', 'Reçues', 'Acceptées', 'Refusées']);
    await waitFor(() => expect(listCalls(requests).at(-1)?.url.searchParams.get('filter')).toBe('TOUTES'));
    expect(listCalls(requests).at(-1)?.url.searchParams.get('pageSize')).toBe('6');
    // Compteurs fournis par le serveur, affichés sur les onglets.
    expect(await within(tablist).findByRole('tab', { name: 'Reçues 1' })).toBeInTheDocument();

    for (const [label, filter] of [
      ['Envoyées', 'ENVOYEES'],
      ['Reçues', 'RECUES'],
      ['Acceptées', 'ACCEPTEES'],
      ['Refusées', 'REFUSEES'],
      ['Toutes', 'TOUTES'],
    ] as const) {
      await user.click(within(tablist).getByRole('tab', { name: new RegExp(`^${label}`) }));
      await waitFor(() => expect(listCalls(requests).at(-1)?.url.searchParams.get('filter')).toBe(filter));
      expect(within(tablist).getByRole('tab', { name: new RegExp(`^${label}`) })).toHaveAttribute('aria-selected', 'true');
    }
  });

  it('recherche par n° de dossier : paramètre `q`', async () => {
    const requests = mockApi(AGENCE);
    renderWithProviders(<RectificationsPage />);
    const user = userEvent.setup();
    await user.type(
      await screen.findByRole('searchbox', {
        name: 'Rechercher un n° de dossier',
      }),
      'ECO-2026-001',
    );
    await waitFor(() => expect(listCalls(requests).at(-1)?.url.searchParams.get('q')).toBe('ECO-2026-001'));
  });

  it('clic sur une ligne : ouvre la page /rectifications/<id>', async () => {
    mockApi(AGENCE);
    renderWithProviders(<RectificationsPage />);
    const user = userEvent.setup();
    const row = (await screen.findByRole('link', { name: /ECO-2026-001/ })).closest('tr') as HTMLElement;
    await user.click(within(row).getByText('Rapport d’expertise'));
    expect(pushMock).toHaveBeenCalledWith('/rectifications/rev-recue');
  });

  it('clavier : le lien du dossier, atteignable par Tab, mène à la même page', async () => {
    mockApi(AGENCE);
    renderWithProviders(<RectificationsPage />);
    const link = await screen.findByRole('link', {
      name: 'Ouvrir la demande de rectification du dossier ECO-2026-001',
    });
    expect(link).toHaveAttribute('href', '/rectifications/rev-recue');
    link.focus();
    expect(link).toHaveFocus();
  });

  it('place : consultation de toutes les demandes, sans filtres Envoyées/Reçues ni colonne Sens', async () => {
    mockApi(OPERATEUR, [{ ...SENT, direction: undefined, canDecide: false }]);
    renderWithProviders(<RectificationsPage />);
    const tablist = await screen.findByRole('tablist');
    expect(
      within(tablist)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['Toutes', 'Acceptées', 'Refusées']);
    const row = (await screen.findByRole('link', { name: /ECO-2026-002/ })).closest('tr') as HTMLElement;
    expect(within(row).getByText('SAA → CASH')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Sens' })).not.toBeInTheDocument();
  });

  it('liste vide : message propre à l’écran', async () => {
    mockApi(AGENCE, []);
    renderWithProviders(<RectificationsPage />);
    expect(await screen.findByText('Aucune demande de rectification.')).toBeInTheDocument();
  });
});
