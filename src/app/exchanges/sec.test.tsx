import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MeResponse, RecoursHistoryEntry, RecoursItem, RecoursState } from '@/lib/types';
import { FetchRequest, mockFetchRequests, renderWithProviders } from '@/test/render';
import { visibleRecoursActions } from '@/lib/recours-actions';
import { ExchangeDetail } from '@/components/exchanges/ExchangeDetail';

/**
 * SEC-17 / SEC-25 / SEC-32 / SEC-46 — fiche recours (`/exchanges/[id]`) :
 * actions proposées selon le rôle (un rôle place n'accepte, ne s'oppose, ne
 * lève ni ne conteste), historique d'audit réservé à la place, erreurs 409
 * traduites et fiche relue par l'API.
 */

const OPERATEUR: MeResponse = { user: { id: 'u-op', name: 'Op.', email: 'op@uar.dz' }, role: 'OPERATEUR_PLACE', privileges: ['exchange', 'decide'] };
const DESTINATAIRE: MeResponse = { user: { id: 'u-saa', name: 'Corr. SAA', email: 'c@saa.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['exchange'], company: 'SAA' };
const DEMANDEUR: MeResponse = { user: { id: 'u-caat', name: 'Corr. CAAT', email: 'c@caat.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['exchange'], company: 'CAAT' };

function recours(state: RecoursState, overrides: Partial<RecoursItem> = {}): RecoursItem {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    reference: 'REC-2026-00296',
    claimId: 'c-1',
    from: 'CAAT',
    to: 'SAA',
    state,
    requestSentAt: '2026-10-01T08:00:00.000Z',
    amount: 150_000,
    timer: { timerType: 'AUCUN', remainingDays: 0, expired: false },
    createdAt: '2026-10-01T08:00:00.000Z',
    ...overrides,
  };
}

const HISTORY: RecoursHistoryEntry[] = [
  { at: '2026-10-01T08:00:00.000Z', action: 'creation', toState: 'EN_ATTENTE', actorId: 'u-caat', actorRole: 'CORRESPONDANT_IDA', onBehalfOf: 'CAAT' },
  { at: '2026-10-05T08:00:00.000Z', action: 'opposer', fromState: 'EN_ATTENTE', toState: 'OPPOSITION', actorId: 'u-saa', actorRole: 'CORRESPONDANT_IDA', onBehalfOf: 'SAA', reason: 'Responsabilité contestée' },
];

function mockApi(me: MeResponse, item: RecoursItem, onTransition?: (req: FetchRequest) => { status?: number; body: unknown }) {
  const requests: FetchRequest[] = [];
  let detail = item;
  mockFetchRequests((req) => {
    requests.push(req);
    const base = `/api/v1/recours/${item.id}`;
    if (req.method === 'POST' && req.pathname === `${base}/transition`) {
      const res = onTransition ? onTransition(req) : { body: { id: item.id, state: 'COMMISSION', timer: item.timer, transitionedAt: '' } };
      if (!res.status || res.status < 400) detail = { ...item, state: 'COMMISSION', commissionAt: '2026-10-19T08:00:00.000Z' };
      return res;
    }
    switch (req.pathname) {
      case '/api/v1/me':
        return { body: me };
      case '/api/v1/referential/opposition-motifs':
      case '/api/v1/documents':
        return { body: [] };
      case base:
        return { body: detail };
      case `${base}/history`:
        return me.company ? { status: 404, body: { code: 'NOT_FOUND', message: 'Recours introuvable.' } } : { body: HISTORY };
      default:
        return undefined;
    }
  });
  return requests;
}

function renderDetail(me: MeResponse, item: RecoursItem, onTransition?: (req: FetchRequest) => { status?: number; body: unknown }) {
  const requests = mockApi(me, item, onTransition);
  renderWithProviders(<ExchangeDetail id={item.id} />);
  return requests;
}

describe('Fiche recours (/exchanges/[id]) — actions selon le rôle et audit de place', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('visibleRecoursActions : miroir des règles du backend', () => {
    expect(visibleRecoursActions(recours('EN_ATTENTE'), OPERATEUR)).toEqual([]);
    expect(visibleRecoursActions(recours('EN_ATTENTE'), DESTINATAIRE)).toEqual(['accepter', 'opposer']);
    expect(visibleRecoursActions(recours('EN_ATTENTE'), DEMANDEUR)).toEqual([]);
    // Décision métier 2026-11-12 : « Abandonner le recours » remplace « Lever l'opposition » ; libellé « Accepter l’opposition » (retour client 2026-11-17).
    expect(visibleRecoursActions(recours('OPPOSITION'), DEMANDEUR)).toEqual(['abandonner_recours', 'contester']);
    expect(visibleRecoursActions(recours('OPPOSITION'), OPERATEUR)).toEqual([]);
    // Retour client 2026-11-12 (Art. 12 al. 4) : la transmission en commission n'est plus un acte de la place.
    expect(visibleRecoursActions(recours('CONTESTATION'), OPERATEUR)).toEqual([]);
    // Retour client 2026-11-08 : la destinataire peut aussi accepter la contestation (→ réglé).
    expect(visibleRecoursActions(recours('CONTESTATION'), DESTINATAIRE)).toEqual(['accepter_contestation', 'transmettre_commission']);
    // Retour client 2026-11-12 : la demanderesse ne transmet plus en commission.
    expect(visibleRecoursActions(recours('CONTESTATION'), DEMANDEUR)).toEqual([]);
    expect(visibleRecoursActions(recours('COMMISSION'), OPERATEUR)).toEqual(['cloturer_commission_favorable', 'cloturer_commission_defavorable']);
    expect(visibleRecoursActions(recours('COMMISSION'), DESTINATAIRE)).toEqual([]);
  });

  it('SEC-17 : OPERATEUR_PLACE — ni Accepter ni Opposer sur un recours en attente', async () => {
    renderDetail(OPERATEUR, recours('EN_ATTENTE'));

    expect(await screen.findByText('Aucune action disponible dans cet état pour votre profil.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accepter' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Formuler une opposition' })).not.toBeInTheDocument();
  });

  it('SEC-17 : historique d’audit affiché dans le fil d’échanges pour un rôle place', async () => {
    renderDetail(OPERATEUR, recours('OPPOSITION'));

    const history = await screen.findByRole('region', { name: 'Historique des transitions (audit de place)' });
    await within(history).findByText('Création du recours');
    expect(history).toHaveTextContent('EN_ATTENTE → OPPOSITION');
    expect(history).toHaveTextContent('au nom de SAA');
    expect(history).toHaveTextContent('Responsabilité contestée');
  });

  it('rôle compagnie : l’historique d’audit n’est ni affiché ni demandé', async () => {
    const requests = renderDetail(DESTINATAIRE, recours('EN_ATTENTE'));

    await screen.findByRole('button', { name: 'Accepter' });
    expect(screen.queryByRole('region', { name: 'Historique des transitions (audit de place)' })).not.toBeInTheDocument();
    expect(requests.some((r) => r.pathname.endsWith('/history'))).toBe(false);
  });

  it('transition réussie : la fiche est relue par l’API (nouvel état affiché)', async () => {
    // Retour client 2026-11-12 : la destinataire transmet (plus la place).
    const requests = renderDetail(DESTINATAIRE, recours('CONTESTATION'));
    const user = userEvent.setup();

    // Client 06/12 : la transmission ouvre un motif FACULTATIF ; rien n'est envoyé avant la confirmation.
    await user.click(await screen.findByRole('button', { name: 'Transmettre en commission' }));
    const form = screen.getByRole('group', { name: 'Transmettre en commission' });
    expect(requests.some((r) => r.method === 'POST')).toBe(false);
    await user.type(within(form).getByLabelText('Motif de la transmission (facultatif)'), 'Désaccord sur le montant');
    await user.click(within(form).getByRole('button', { name: 'Transmettre à la Commission' }));
    await waitFor(() => expect(requests.find((r) => r.method === 'POST')?.body).toEqual({ action: 'transmettre_commission', reason: 'Désaccord sur le montant' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Transmettre en commission' })).not.toBeInTheDocument());
    expect(screen.getByText('Aucune action disponible dans cet état pour votre profil.')).toBeInTheDocument();
  });

  // Décision métier 2026-11-12 (Convention IDA, Art. 12 et 16) : la demanderesse abandonne son recours au lieu de
  // « lever » l'opposition — bouton à contour, jamais vert, confirmation avant tout envoi.
  it('« Accepter l’opposition » (abandon du recours) : bouton vert, rien n’est envoyé avant la confirmation', async () => {
    const requests = renderDetail(DEMANDEUR, recours('OPPOSITION'));
    const user = userEvent.setup();

    expect(screen.queryByRole('button', { name: 'Lever l’opposition' })).not.toBeInTheDocument();
    const abandon = await screen.findByRole('button', { name: 'Accepter l’opposition' });
    expect(abandon).toHaveClass('btn-primary');
    expect(abandon).not.toHaveClass('btn-outline');
    await user.click(abandon);
    const dialog = screen.getByRole('alertdialog', { name: 'Accepter l’opposition ?' });
    expect(dialog).toHaveTextContent('Vous acceptez l’opposition de SAA');
    expect(dialog).toHaveTextContent('n’entrera pas en compensation');
    expect(requests.some((r) => r.method === 'POST')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Accepter l’opposition' }));
    await waitFor(() => expect(requests.find((r) => r.method === 'POST')?.body).toMatchObject({ action: 'abandonner_recours' }));
  });

  it.each([
    ['CONFLIT_CONCURRENT', 409, 'Le dossier a été modifié entre-temps : rechargez-le avant de recommencer.'],
    ['DECISION_COMMISSION_REQUISE', 409, 'La clôture exige une décision de commission prononcée, de même sens, dont le PV est signé.'],
  ])('erreur %s : message traduit', async (code, status, message) => {
    renderDetail(OPERATEUR, recours('COMMISSION'), () => ({ status, body: { code, message: 'texte serveur' } }));
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Clôturer (favorable)' }));
    expect(await screen.findByText(message)).toBeInTheDocument();
  });
});
