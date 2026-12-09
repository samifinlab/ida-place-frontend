import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClaimColumnDef, MeResponse, RectificationItem } from '@/lib/types';
import { FetchRequest, mockFetchRequests, renderWithProviders } from '@/test/render';
import { RectificationDetail } from './RectificationDetail';

/**
 * Retours client 30/11 — page de détail d'une demande de rectification (`/rectifications/[id]`) :
 * « Accepter » et « Refuser » côte à côte ; motif caché ; « Refuser » → zone « Motif du refus » avec
 * « Envoyer » (inactif tant que vide) et « Annuler » ; « Annuler » masque la zone et ses boutons.
 */

const REV_ID = 'rev-1';
const AGENCE: MeResponse = { user: { id: 'u-ag', name: 'Agent SAA', email: 'ag@saa.dz' }, role: 'AGENCE', privileges: ['exchange'], company: 'SAA', agency: 'AG-16-01' };
const COLUMNS: ClaimColumnDef[] = [{ index: 30, key: 'montantExpertise', label: 'Montant expertisé', group: 'IDENTIFICATION', type: 'number' }];

function item(overrides: Partial<RectificationItem> = {}): RectificationItem {
  return {
    id: REV_ID,
    claimId: 'clm-1',
    claimRef: 'ECO-2026-001',
    requesterCompany: 'CAAT',
    requestedForCompany: 'CAAT',
    adverseCompany: 'SAA',
    direction: 'RECUE',
    status: 'A_ACCEPTER_ADVERSE',
    changes: [{ field: 'montantExpertise', category: 'C3b', before: 100000, after: 150000 }],
    motif: 'RAPPORT_EXPERTISE',
    requestedBy: 'Agent CAAT',
    requestedByRole: 'AGENCE',
    requestedAt: '2026-11-29T10:00:00.000Z',
    adverseDeadline: '2026-12-15T10:00:00.000Z',
    canDecide: true,
    ...overrides,
  };
}

interface Handlers {
  detail?: () => { status?: number; body: unknown };
  accept?: () => { status?: number; body: unknown };
  refuse?: () => { status?: number; body: unknown };
}

function mockApi(h: Handlers = {}) {
  const requests: FetchRequest[] = [];
  mockFetchRequests((req) => {
    requests.push(req);
    if (req.pathname === '/api/v1/me') return { body: AGENCE };
    if (req.pathname === '/api/v1/claims/import/columns/v2') return { body: COLUMNS };
    if (req.method === 'POST' && req.pathname === `/api/v1/rectifications/${REV_ID}/adverse-accept`) return h.accept?.();
    if (req.method === 'POST' && req.pathname === `/api/v1/rectifications/${REV_ID}/adverse-refuse`) return h.refuse?.();
    if (req.pathname === `/api/v1/rectifications/${REV_ID}`) return h.detail ? h.detail() : { body: item() };
    return undefined;
  });
  return requests;
}

const posts = (requests: FetchRequest[]) => requests.filter((r) => r.method === 'POST');

describe('Rectifications : page de détail', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('détail : retour à la liste, dossier, sens, statut, changements ; Accepter et Refuser côte à côte, motif caché', async () => {
    mockApi();
    renderWithProviders(<RectificationDetail id={REV_ID} />);

    expect(screen.getByRole('link', { name: 'Retour aux rectifications' })).toHaveAttribute('href', '/rectifications');
    expect(await screen.findByRole('link', { name: 'ECO-2026-001' })).toHaveAttribute('href', '/dossiers/clm-1');
    expect(screen.getByText('Reçue')).toBeInTheDocument();
    expect(screen.getByText('En attente de l’adverse')).toBeInTheDocument();
    expect(await screen.findByText('Montant expertisé')).toBeInTheDocument();

    const decision = screen.getByRole('region', { name: 'Votre réponse' });
    const buttons = within(decision).getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Accepter', 'Refuser']);
    // Côte à côte : même conteneur de boutons.
    expect(buttons[0].parentElement).toBe(buttons[1].parentElement);
    expect(screen.queryByLabelText('Motif du refus (obligatoire)')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Envoyer' })).not.toBeInTheDocument();
  });

  it('Refuser : zone du motif avec Envoyer (inactif si vide) et Annuler ; Annuler masque zone et boutons', async () => {
    mockApi();
    renderWithProviders(<RectificationDetail id={REV_ID} />);
    const user = userEvent.setup();

    const refuse = await screen.findByRole('button', { name: 'Refuser' });
    expect(refuse).toHaveAttribute('aria-expanded', 'false');
    await user.click(refuse);
    expect(refuse).toHaveAttribute('aria-expanded', 'true');
    const reason = screen.getByLabelText('Motif du refus (obligatoire)');
    expect(reason).toHaveFocus();
    const send = screen.getByRole('button', { name: 'Envoyer' });
    expect(send).toBeDisabled();
    await user.type(reason, '   ');
    expect(send).toBeDisabled();
    await user.type(reason, 'Montant non justifié');
    expect(send).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByLabelText('Motif du refus (obligatoire)')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Envoyer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Annuler' })).not.toBeInTheDocument();
    expect(refuse).toHaveFocus();

    // Réouverte : le motif saisi avant l'annulation est effacé.
    await user.click(refuse);
    expect(screen.getByLabelText('Motif du refus (obligatoire)')).toHaveValue('');
  });

  it('Envoyer : POST adverse-refuse avec le motif, puis le détail est relu', async () => {
    let decided = false;
    const requests = mockApi({
      detail: () => ({ body: decided ? item({ status: 'REFUSEE_ADVERSE', canDecide: false, adverseResponse: 'REFUSEE', adverseReason: 'Montant non justifié' }) : item() }),
      refuse: () => {
        decided = true;
        return { body: item({ status: 'REFUSEE_ADVERSE', canDecide: false }) };
      },
    });
    renderWithProviders(<RectificationDetail id={REV_ID} />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Refuser' }));
    await user.type(screen.getByLabelText('Motif du refus (obligatoire)'), '  Montant non justifié ');
    await user.click(screen.getByRole('button', { name: 'Envoyer' }));

    await waitFor(() => expect(posts(requests).map((r) => r.pathname)).toEqual([`/api/v1/rectifications/${REV_ID}/adverse-refuse`]));
    expect(posts(requests)[0].body).toEqual({ reason: 'Montant non justifié' });
    expect(await screen.findByText('Demande refusée.')).toBeInTheDocument();
    expect(await screen.findByText('Refusée par l’adverse')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Votre réponse' })).not.toBeInTheDocument();
  });

  it('Accepter : POST adverse-accept', async () => {
    let decided = false;
    const requests = mockApi({
      detail: () => ({ body: decided ? item({ status: 'APPLIQUEE', canDecide: false, adverseResponse: 'ACCEPTEE' }) : item() }),
      accept: () => {
        decided = true;
        return { body: item({ status: 'APPLIQUEE', canDecide: false }) };
      },
    });
    renderWithProviders(<RectificationDetail id={REV_ID} />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Accepter' }));
    await waitFor(() => expect(posts(requests).map((r) => r.pathname)).toEqual([`/api/v1/rectifications/${REV_ID}/adverse-accept`]));
    expect(await screen.findByText('Demande acceptée.')).toBeInTheDocument();
    expect(await screen.findByText('Appliquée')).toBeInTheDocument();
  });

  it('sans droit de décision (canDecide faux) : ni Accepter ni Refuser', async () => {
    mockApi({ detail: () => ({ body: item({ direction: 'ENVOYEE', canDecide: false }) }) });
    renderWithProviders(<RectificationDetail id={REV_ID} />);
    expect(await screen.findByText('Envoyée')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accepter' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Refuser' })).not.toBeInTheDocument();
  });

  it('hors périmètre (404) : message dédié', async () => {
    mockApi({ detail: () => ({ status: 404, body: { code: 'NOT_FOUND', message: 'Demande de rectification introuvable.' } }) });
    renderWithProviders(<RectificationDetail id={REV_ID} />);
    expect(await screen.findByText('Cette demande de rectification est introuvable ou hors de votre périmètre.')).toBeInTheDocument();
  });
});
