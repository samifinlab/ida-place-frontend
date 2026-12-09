import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FetchRequest, mockFetchRequests, renderWithProviders } from '@/test/render';
import { MeResponse, RecoursItem, RecoursState } from '@/lib/types';
import { ExchangeDetail } from './ExchangeDetail';

/**
 * Avis expert 01/12 (volet B) — fiche recours, révisée par le client 06/12 :
 *  - demande de la partie B vue par A : étiquette seule, plus de section « Demande de la partie B » (dommages, part
 *    de A appliquée…) ; montant = montant saisi, libellé « Montant » sans pourcentage ;
 *  - plus de solde net indicatif entre les deux demandes ;
 *  - litige commun sur la responsabilité : demande suspendue (bandeau, aucune action des parties), part de A retenue
 *    par la demande « lead » (`decidedResponsabiliteA`) ; plus d'objet de l'opposition (aucun `disputeScope`) ;
 *  - la demande de B se présente depuis « Dossiers IDA » : aucune carte ni message du volet B sur la fiche.
 */

const AGENCE_CAAT: MeResponse = { user: { id: 'u-a', name: 'Agence Oran', email: 'a@caat.dz' }, role: 'AGENCE', privileges: ['exchange', 'insert'], company: 'CAAT', agency: 'AG-31-01' };
const AGENCE_SAA: MeResponse = { user: { id: 'u-b', name: 'Agence Alger', email: 'b@saa.dz' }, role: 'AGENCE', privileges: ['exchange', 'insert'], company: 'SAA', agency: 'SAA-16-01' };

/** Demande de A (CAAT, agence AG-31-01) adressée à B (SAA, agence SAA-16-01). */
function demandeA(state: RecoursState, overrides: Partial<RecoursItem> = {}): RecoursItem {
  return {
    id: 'r-a',
    reference: 'REC-2026-00600',
    claimId: 'c-a',
    from: 'CAAT',
    to: 'SAA',
    fromAgency: 'AG-31-01',
    toAgency: 'SAA-16-01',
    side: 'A',
    state,
    requestSentAt: '2026-12-01T08:00:00.000Z',
    amount: 60_000,
    timer: { timerType: 'AUCUN', remainingDays: 0, expired: false },
    createdAt: '2026-12-01T08:00:00.000Z',
    ...overrides,
  };
}

/** Demande de B (SAA) sur le dossier de A : `from` = SAA, `to` = CAAT. */
function demandeB(state: RecoursState, overrides: Partial<RecoursItem> = {}): RecoursItem {
  return {
    id: 'r-b',
    reference: 'REC-2026-00601',
    claimId: 'c-a',
    from: 'SAA',
    to: 'CAAT',
    fromAgency: 'SAA-16-01',
    toAgency: 'AG-31-01',
    side: 'B',
    state,
    requestSentAt: '2026-12-01T09:00:00.000Z',
    amount: 40_000,
    damageAmount: 80_000,
    sharePct: 50,
    expertiseRef: 'EXP-2026-77',
    baremeCode: 'CAS-10',
    linkedRecoursId: 'r-a',
    claimant: { company: 'SAA', agency: 'SAA-16-01', agencyName: 'SAA Alger Centre', assureIdentite: 'Samia Haddad', police: 'POL-SAA-9', plate: '31002-121-31' },
    timer: { timerType: 'AUCUN', remainingDays: 0, expired: false },
    createdAt: '2026-12-01T09:00:00.000Z',
    ...overrides,
  };
}

function mockApi(me: MeResponse, items: RecoursItem[], extra?: (req: FetchRequest) => { status?: number; body: unknown } | undefined) {
  const writes: FetchRequest[] = [];
  const fetchFn = mockFetchRequests((req) => {
    if (req.method !== 'GET') {
      writes.push(req);
      return { body: { id: req.pathname.split('/')[4], state: 'REGLE', timer: items[0].timer, transitionedAt: '' } };
    }
    const custom = extra?.(req);
    if (custom) return custom;
    if (req.pathname === '/api/v1/me') return { body: me };
    for (const item of items) if (req.pathname === `/api/v1/recours/${item.id}`) return { body: item };
    if (req.pathname === '/api/v1/referential/opposition-motifs' || req.pathname === '/api/v1/documents') return { body: [] };
    return undefined;
  });
  return { writes, fetchFn };
}

describe('Fiche recours : volet B, litige commun (avis expert 01/12, client 06/12)', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/exchanges/r-b');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('demande de la partie B vue par A : étiquette, montant saisi, plus de section de détail', async () => {
    mockApi(AGENCE_CAAT, [demandeB('EN_ATTENTE')]);
    renderWithProviders(<ExchangeDetail id="r-b" />);

    // A (destinataire de la demande de B) répond : accepter ou s'opposer.
    expect(await screen.findByRole('button', { name: 'Formuler une opposition' })).toBeInTheDocument();
    expect(screen.getByText('Demande de la partie B')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Demande de la partie B' })).not.toBeInTheDocument();
    expect(screen.getAllByText(/40\s000 DA/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/80\s000 DA/)).not.toBeInTheDocument();
    expect(screen.queryByText('Part de responsabilité de A appliquée')).not.toBeInTheDocument();
    expect(screen.queryByText('Samia Haddad · POL-SAA-9 · 31002-121-31')).not.toBeInTheDocument();
    expect(screen.queryByText('EXP-2026-77')).not.toBeInTheDocument();
    expect(screen.queryByText(/RIB/)).not.toBeInTheDocument();
  });

  it('demandes croisées sur le même dossier : « Notre demande / Demande adverse », montant sans pourcentage, plus de solde net', async () => {
    const ours = demandeB('EN_ATTENTE', {
      crossed: { id: 'r-a', reference: 'REC-2026-00600', from: 'CAAT', to: 'SAA', fromAgency: 'AG-31-01', toAgency: 'SAA-16-01', amount: 60_000, state: 'EN_ATTENTE', side: 'A', sameClaim: true },
      responsibilitySplit: { creditorPct: 50, debtorPct: 50 },
    });
    mockApi(AGENCE_SAA, [ours, demandeA('EN_ATTENTE', { crossed: { id: 'r-b', reference: 'REC-2026-00601', from: 'SAA', to: 'CAAT', amount: 40_000, state: 'EN_ATTENTE', side: 'B', sameClaim: true } })]);
    renderWithProviders(<ExchangeDetail id="r-b" />);

    // Ordre « Notre demande » puis « Demande adverse » une fois le profil connu (`/me`).
    await screen.findByRole('tab', { name: /Notre demande/ });
    const tabs = screen.getAllByRole('tab');
    expect(tabs[0]).toHaveAccessibleName(expect.stringContaining('Notre demande'));
    expect(tabs[1]).toHaveAccessibleName(expect.stringContaining('Demande adverse'));
    expect(screen.getByText('Même dossier')).toBeInTheDocument();
    // Client 06/12 : le montant est saisi, jamais divisé : « Montant », pas « Montant (50 %) ».
    expect(screen.getByText('Montant')).toBeInTheDocument();
    expect(screen.queryByText(/^Montant \(/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Solde net indicatif/)).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Demande de la partie B' })).not.toBeInTheDocument();
  });

  it('litige commun : demande suspendue, bandeau avec la demande liée, aucune action des parties', async () => {
    const suspended = demandeB('OPPOSITION', {
      dispute: { scope: 'RESPONSABILITE', leadRecoursId: 'r-a', since: '2026-12-01T10:00:00.000Z', suspended: true },
      crossed: { id: 'r-a', reference: 'REC-2026-00600', from: 'CAAT', to: 'SAA', amount: 60_000, state: 'CONTESTATION', side: 'A', sameClaim: true },
    });
    mockApi(AGENCE_SAA, [suspended, demandeA('CONTESTATION')]);
    renderWithProviders(<ExchangeDetail id="r-b" />);

    expect(await screen.findByText('Demande suspendue : litige commun sur la responsabilité en cours (demande liée REC-2026-00600).')).toBeInTheDocument();
    expect(await screen.findByText('Aucune action disponible dans cet état pour votre profil.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Contester' })).not.toBeInTheDocument();
  });

  it('opposition à une demande liée : plus d’« Objet de l’opposition », aucun `disputeScope` envoyé', async () => {
    window.history.replaceState(null, '', '/exchanges/r-a');
    // A s'oppose à la demande de B (demande liée par `linkedRecoursId`).
    const { writes } = mockApi(AGENCE_CAAT, [demandeB('EN_ATTENTE')]);
    renderWithProviders(<ExchangeDetail id="r-b" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Formuler une opposition' }));
    expect(screen.queryByRole('group', { name: 'Objet de l’opposition' })).not.toBeInTheDocument();
    expect(screen.queryByText('Objet de l’opposition')).not.toBeInTheDocument();

    // Catalogue vide : attestation seule exigée.
    const confirm = screen.getByRole('button', { name: "Confirmer l'opposition" });
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByLabelText("Cette opposition n'est pas motivée par une non-déclaration"));
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({ pathname: '/api/v1/recours/r-b/transition', body: { action: 'opposer' } });
    expect(writes[0].body).not.toHaveProperty('disputeScope');
  });

  it('opposition à une demande seule : aucun `disputeScope`', async () => {
    window.history.replaceState(null, '', '/exchanges/r-a');
    const { writes } = mockApi(AGENCE_SAA, [demandeA('EN_ATTENTE', { side: undefined })]);
    renderWithProviders(<ExchangeDetail id="r-a" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Formuler une opposition' }));
    fireEvent.click(screen.getByLabelText("Cette opposition n'est pas motivée par une non-déclaration"));
    fireEvent.click(screen.getByRole('button', { name: "Confirmer l'opposition" }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].body).not.toHaveProperty('disputeScope');
  });

  it('demande « lead » d’un litige commun : part de A retenue facultative, bornée à 0..100, envoyée en `decidedResponsabiliteA`', async () => {
    window.history.replaceState(null, '', '/exchanges/r-a');
    const lead = demandeA('CONTESTATION', {
      dispute: { scope: 'RESPONSABILITE', leadRecoursId: 'r-a', since: '2026-12-01T10:00:00.000Z', suspended: false },
      linkedRecoursId: undefined,
    });
    const { writes } = mockApi(AGENCE_SAA, [lead]);
    renderWithProviders(<ExchangeDetail id="r-a" />);

    expect(await screen.findByText(/^Litige commun sur la responsabilité : cette demande porte le litige des deux demandes/)).toBeInTheDocument();
    const share = await screen.findByLabelText(/^Part de responsabilité de A retenue \(%\)/);
    const accept = screen.getByRole('button', { name: 'Accepter la contestation' });
    fireEvent.change(share, { target: { value: '150' } });
    expect(screen.getByText('Saisissez un pourcentage entre 0 et 100.')).toBeInTheDocument();
    expect(accept).toBeDisabled();
    fireEvent.change(share, { target: { value: '40' } });
    expect(accept).toBeEnabled();
    fireEvent.click(accept);

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({ pathname: '/api/v1/recours/r-a/transition', body: { action: 'accepter_contestation', decidedResponsabiliteA: 40 } });
  });

  it('la partie B, destinataire de la demande de A : ni carte du volet B ni message de refus sur la fiche', async () => {
    window.history.replaceState(null, '', '/exchanges/r-a');
    const { fetchFn } = mockApi(AGENCE_SAA, [demandeA('EN_ATTENTE')], (req) =>
      req.pathname === '/api/v1/claims/c-a/volet-b' ? { body: { allowed: false, reason: 'DOSSIER_NON_CONFIRME' } } : undefined,
    );
    renderWithProviders(<ExchangeDetail id="r-a" />);

    expect(await screen.findByRole('button', { name: 'Formuler une opposition' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Présenter notre demande/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Le dossier doit d’abord être confirmé par la partie B.')).not.toBeInTheDocument();
    expect(fetchFn.mock.calls.some(([input]) => String(input).includes('/volet-b'))).toBe(false);
  });
});
