import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CancellationPreview, CancellationRequestView, MeResponse } from '@/lib/types';
import { FetchRequest, mockFetchRequests, renderWithProviders } from '@/test/render';
import AnnulationsPage from './page';

/**
 * Écran « Annulations » — historique (retours 22/11 : on annule depuis les listes) ; les demandes de
 * l'ancien circuit à quatre yeux (incident 2026-11-09) restent consultables et se tranchent ici.
 */

const OPERATEUR: MeResponse = { user: { id: 'u-op', name: 'Opérateur A', email: 'op@finlab.dz' }, role: 'OPERATEUR_PLACE', privileges: ['cancelPropose', 'decide'] };
const ADMIN_UAR: MeResponse = { user: { id: 'u-uar', name: 'Admin UAR B', email: 'uar@uar.dz' }, role: 'ADMIN_UAR', privileges: ['cancelPropose', 'cancelApprove'] };
const AUDITEUR: MeResponse = { user: { id: 'u-aud', name: 'Auditeur', email: 'aud@csa.dz' }, role: 'AUDITEUR_CSA', privileges: [] };
const CORRESPONDANT: MeResponse = { user: { id: 'u-co', name: 'Correspondant', email: 'c@caat.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['cancelPropose'], company: 'CAAT' };

const CLAIM_ID = '7f2c1a4e-0000-4000-8000-000000000001';
const RECOURS_ID = '7f2c1a4e-0000-4000-8000-000000000002';

const TARGETS: CancellationPreview['targets'] = {
  claims: [{ id: CLAIM_ID, company: 'CAAT', numEconstat: 'ECO-2026-001', state: 'EN_RECOURS' }],
  recours: [{ id: RECOURS_ID, reference: 'REC-2026-00003', fromState: 'EN_ATTENTE', keptRef: 'REC-2026-00002', claimCancelled: true }],
  matchItems: 1,
  fraudCases: 2,
};

function request(overrides: Partial<CancellationRequestView> = {}): CancellationRequestView {
  return {
    id: 'req-1',
    reference: 'ANN-20261109-7F2C',
    motif: 'DOUBLON_IMPORT',
    decisionRef: 'INC-2026-11-09-01',
    status: 'A_APPROUVER',
    proposedBy: 'Opérateur A',
    proposedAt: '2026-11-09T09:00:00.000Z',
    ...overrides,
  };
}

interface Handlers {
  list?: CancellationRequestView[];
  detail?: () => CancellationRequestView;
  preview?: (body: unknown) => CancellationPreview;
  propose?: () => { status?: number; body: unknown };
  approve?: () => { status?: number; body: unknown };
  reject?: () => { status?: number; body: unknown };
}

function mockApi(me: MeResponse, h: Handlers = {}) {
  const requests: FetchRequest[] = [];
  mockFetchRequests((req) => {
    requests.push(req);
    if (req.pathname === '/api/v1/me') return { body: me };
    if (req.method === 'POST') {
      if (req.pathname === '/api/v1/cancellations/preview' && h.preview) return { body: h.preview(req.body) };
      if (req.pathname === '/api/v1/cancellations' && h.propose) return h.propose();
      if (req.pathname === '/api/v1/cancellations/req-1/approve' && h.approve) return h.approve();
      if (req.pathname === '/api/v1/cancellations/req-1/reject' && h.reject) return h.reject();
      return undefined;
    }
    if (req.pathname === '/api/v1/cancellations') {
      const status = req.url.searchParams.get('status');
      const items = (h.list ?? []).filter((r) => !status || r.status === status);
      return { body: { page: 1, total: items.length, items } };
    }
    if (req.pathname === '/api/v1/cancellations/req-1' && h.detail) return { body: h.detail() };
    return undefined;
  });
  return requests;
}

const posts = (requests: FetchRequest[]) => requests.filter((r) => r.method === 'POST');

async function openDetail(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByText('ANN-20261109-7F2C'));
  return screen.findByRole('region', { name: 'Aperçu des éléments visés' });
}

describe('Annulations — historique (retours 22/11)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('plus de formulaire de proposition ; l’historique montre l’élément annulé, qui, quand et le motif', async () => {
    mockApi(OPERATEUR, {
      list: [
        request({
          id: 'req-d',
          reference: 'ANN-20261122-AB12',
          motif: 'ANNULATION_DIRECTE',
          decisionRef: 'ANN-20261122-AB12',
          note: 'Dossier saisi deux fois',
          status: 'APPLIQUEE',
          proposedBy: 'Opérateur A',
          decidedBy: 'Opérateur A',
          decidedAt: '2026-11-22T10:00:00.000Z',
          report: { claims: 1, claimRefs: [{ id: CLAIM_ID, numEconstat: 'ECO-2026-001', company: 'CAAT' }], recours: ['REC-2026-00003'], matchItems: 0, fraudCases: 0, claimsRestored: 0 },
        }),
      ],
    });
    renderWithProviders(<AnnulationsPage />);
    const row = (await screen.findByText('ANN-20261122-AB12')).closest('tr')!;
    expect(within(row).getByText('ECO-2026-001 · REC-2026-00003')).toBeInTheDocument();
    expect(within(row).getByText('Dossier saisi deux fois')).toBeInTheDocument();
    expect(within(row).getByText('Opérateur A')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nouvelle proposition' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Proposer une annulation' })).not.toBeInTheDocument();
    // Plus de note d'explication en tête d'écran (retour client 10/12).
    expect(screen.queryByText(/utilisez le bouton « Annuler » de la liste des dossiers/)).not.toBeInTheDocument();
  });
});

describe('Annulations — demandes de l’ancien circuit (quatre yeux)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('liste les demandes ; la fiche explique l’application en une transaction, sans suppression ; « Approuver » appelle /approve', async () => {
    const requests = mockApi(ADMIN_UAR, {
      list: [request()],
      detail: () => request({ targets: TARGETS, blocking: [] }),
      approve: () => ({ body: request({ status: 'APPLIQUEE' }) }),
    });
    renderWithProviders(<AnnulationsPage />);
    const user = userEvent.setup();

    const row = (await screen.findByText('ANN-20261109-7F2C')).closest('tr')!;
    expect(row).toHaveTextContent('Doublon d’import');
    expect(row).toHaveTextContent('À approuver');
    expect(row).toHaveTextContent('Opérateur A');

    await openDetail(user);
    expect(screen.getByText(/en une seule transaction \(tout ou rien\).*rien n’est supprimé/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approuver' }));

    await waitFor(() => expect(posts(requests).map((r) => r.pathname)).toEqual(['/api/v1/cancellations/req-1/approve']));
    expect(await screen.findByText('Annulation approuvée et appliquée.')).toBeInTheDocument();
  });

  it('« Rejeter » exige un motif puis envoie `{reason}`', async () => {
    const requests = mockApi(ADMIN_UAR, {
      list: [request()],
      detail: () => request({ targets: TARGETS, blocking: [] }),
      reject: () => ({ body: request({ status: 'REJETEE', rejectReason: 'Fiche non signée' }) }),
    });
    renderWithProviders(<AnnulationsPage />);
    const user = userEvent.setup();

    await openDetail(user);
    const rejectBtn = screen.getByRole('button', { name: 'Rejeter' });
    expect(rejectBtn).toBeDisabled();
    await user.type(screen.getByLabelText('Motif du rejet'), 'Fiche non signée');
    await user.click(rejectBtn);

    await waitFor(() => expect(posts(requests).map((r) => r.pathname)).toEqual(['/api/v1/cancellations/req-1/reject']));
    expect(posts(requests)[0].body).toEqual({ reason: 'Fiche non signée' });
    expect(await screen.findByText('Demande d’annulation rejetée.')).toBeInTheDocument();
  });

  it('proposant = utilisateur courant : « Approuver » et « Rejeter » masqués', async () => {
    mockApi({ ...ADMIN_UAR, user: { ...ADMIN_UAR.user, name: 'Opérateur A' } }, { list: [request()], detail: () => request({ targets: TARGETS, blocking: [] }) });
    renderWithProviders(<AnnulationsPage />);
    const user = userEvent.setup();

    await openDetail(user);
    expect(screen.getByText('Vous avez proposé cette demande : elle doit être approuvée ou rejetée par une autre personne.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approuver' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rejeter' })).not.toBeInTheDocument();
  });

  it('409 FOUR_EYES : message générique traduit', async () => {
    mockApi(ADMIN_UAR, {
      list: [request()],
      detail: () => request({ targets: TARGETS, blocking: [] }),
      approve: () => ({ status: 409, body: { code: 'FOUR_EYES', message: 'Une annulation est approuvée par une autre personne.' } }),
    });
    renderWithProviders(<AnnulationsPage />);
    const user = userEvent.setup();

    await openDetail(user);
    await user.click(screen.getByRole('button', { name: 'Approuver' }));
    expect(await screen.findByText('Règle des quatre yeux : cette action doit être accomplie par un autre membre que l’auteur.')).toBeInTheDocument();
  });

  it('409 ANNULATION_BLOQUEE : la fiche relue affiche les blocages et « Approuver » se désactive', async () => {
    let blocked = false;
    mockApi(ADMIN_UAR, {
      list: [request()],
      detail: () =>
        request({
          targets: TARGETS,
          blocking: blocked ? [{ code: 'PERIODE_CLOTUREE', message: 'Recours REC-2026-00003 réglé dans une période clôturée (2026-Q3).' }] : [],
        }),
      approve: () => {
        blocked = true;
        return { status: 409, body: { code: 'ANNULATION_BLOQUEE', message: 'La demande ne peut pas être appliquée en l’état : rien n’a été modifié.' } };
      },
    });
    renderWithProviders(<AnnulationsPage />);
    const user = userEvent.setup();

    await openDetail(user);
    expect(screen.getByText('Aucun blocage.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Approuver' }));

    expect(await screen.findByText('La demande ne peut pas être appliquée en l’état : rien n’a été modifié. Consultez les blocages.')).toBeInTheDocument();
    const blocking = await screen.findByText('Blocages (1)');
    expect(blocking.closest('.note')).toHaveTextContent('PERIODE_CLOTUREE');
    expect(screen.getByRole('button', { name: 'Approuver' })).toBeDisabled();
  });

  it('demande appliquée : compte rendu, sans bouton de décision', async () => {
    mockApi(ADMIN_UAR, {
      list: [request({ status: 'APPLIQUEE' })],
      detail: () =>
        request({ status: 'APPLIQUEE', decidedBy: 'Admin UAR B', decidedAt: '2026-11-09T10:00:00.000Z', report: { claims: 1, recours: ['REC-2026-00003'], matchItems: 1, fraudCases: 2, claimsRestored: 0 } }),
    });
    renderWithProviders(<AnnulationsPage />);
    const user = userEvent.setup();

    await user.click(await screen.findByText('ANN-20261109-7F2C'));
    const report = await screen.findByRole('region', { name: 'Compte rendu' });
    expect(report).toHaveTextContent('REC-2026-00003');
    expect(report).toHaveTextContent('rien n’a été supprimé');
    expect(screen.queryByRole('button', { name: 'Approuver' })).not.toBeInTheDocument();
  });

  it('filtre par statut : `GET /cancellations?status=A_APPROUVER`', async () => {
    const requests = mockApi(ADMIN_UAR, { list: [request(), request({ id: 'req-9', reference: 'ANN-20261108-BBBB', status: 'REJETEE' })] });
    renderWithProviders(<AnnulationsPage />);

    await screen.findByText('ANN-20261108-BBBB');
    fireEvent.click(screen.getByRole('tab', { name: 'À approuver' }));
    await waitFor(() => expect(screen.queryByText('ANN-20261108-BBBB')).not.toBeInTheDocument());
    expect(requests.some((r) => r.pathname === '/api/v1/cancellations' && r.url.searchParams.get('status') === 'A_APPROUVER')).toBe(true);
  });
});

describe('Annulations — accès', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('rôle de place sans privilège d’annulation : accès réservé, aucune requête', async () => {
    const requests = mockApi(AUDITEUR);
    renderWithProviders(<AnnulationsPage />);
    expect(await screen.findByText(/réservé aux rôles de place disposant du privilège/)).toBeInTheDocument();
    expect(requests.some((r) => r.pathname.startsWith('/api/v1/cancellations'))).toBe(false);
  });

  it('profil compagnie : écran réservé à la place', async () => {
    const requests = mockApi(CORRESPONDANT);
    renderWithProviders(<AnnulationsPage />);
    expect(await screen.findByText(/réservé aux profils de la place/)).toBeInTheDocument();
    expect(requests.some((r) => r.pathname.startsWith('/api/v1/cancellations'))).toBe(false);
  });
});
