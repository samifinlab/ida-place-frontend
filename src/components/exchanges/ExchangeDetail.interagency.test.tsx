import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MeResponse, RecoursItem, RecoursState } from '@/lib/types';
import { mockFetchRequests, renderWithProviders } from '@/test/render';
import { isInterAgencyRecours, recoursSides, visibleRecoursActions } from '@/lib/recours-actions';
import { buildRecoursExchangeEvents } from '@/lib/recours-timeline';
import { ExchangeDetail } from './ExchangeDetail';

/**
 * Retour client 01/12 : un accident entre deux agences d'une même compagnie est un dossier IDA ordinaire ; le
 * recours part d'agence à agence (`from === to`, `fromAgency`/`toAgency` servis par l'API). Un compte « Agence »
 * est demanderesse ou destinataire selon SON agence ; un compte « Compagnie » garde les deux côtés à l'affichage,
 * mais n'agit plus pour un côté tenu par une agence (avis expert 01/12 : seules les agences agissent).
 */

const AGENCE_A: MeResponse = { user: { id: 'u-a', name: 'Agence Oran', email: 'a@caat.dz' }, role: 'AGENCE', privileges: ['exchange'], company: 'CAAT', agency: 'AG-31-01' };
const AGENCE_B: MeResponse = { user: { id: 'u-b', name: 'Agence Alger', email: 'b@caat.dz' }, role: 'AGENCE', privileges: ['exchange'], company: 'CAAT', agency: 'AG-16-02' };
const AGENCE_TIERCE: MeResponse = { user: { id: 'u-c', name: 'Agence Blida', email: 'c@caat.dz' }, role: 'AGENCE', privileges: ['exchange'], company: 'CAAT', agency: 'AG-09-01' };
const COMPAGNIE: MeResponse = { user: { id: 'u-co', name: 'Corr. CAAT', email: 'co@caat.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['exchange'], company: 'CAAT' };

function recours(state: RecoursState, overrides: Partial<RecoursItem> = {}): RecoursItem {
  return {
    id: '22222222-2222-4222-8222-222222222222',
    reference: 'REC-2026-00410',
    claimId: 'c-ia',
    from: 'CAAT',
    to: 'CAAT',
    fromAgency: 'AG-31-01',
    toAgency: 'AG-16-02',
    state,
    requestSentAt: '2026-11-20T08:00:00.000Z',
    amount: 90_000,
    timer: { timerType: 'AUCUN', remainingDays: 0, expired: false },
    createdAt: '2026-11-20T08:00:00.000Z',
    ...overrides,
  };
}

function renderDetail(me: MeResponse, item: RecoursItem) {
  mockFetchRequests((req) => {
    switch (req.pathname) {
      case '/api/v1/me':
        return { body: me };
      case '/api/v1/referential/opposition-motifs':
      case '/api/v1/documents':
        return { body: [] };
      case `/api/v1/recours/${item.id}`:
        return { body: item };
      default:
        return undefined;
    }
  });
  renderWithProviders(<ExchangeDetail id={item.id} />);
}

describe('Recours inter-agences (retour client 01/12)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('côté décidé par l’agence : A demanderesse, B destinataire, compte Compagnie les deux, autre agence aucun', () => {
    const r = recours('EN_ATTENTE');
    expect(isInterAgencyRecours(r)).toBe(true);
    expect(recoursSides(r, AGENCE_A)).toEqual({ from: true, to: false });
    expect(recoursSides(r, AGENCE_B)).toEqual({ from: false, to: true });
    expect(recoursSides(r, AGENCE_TIERCE)).toEqual({ from: false, to: false });
    expect(recoursSides(r, COMPAGNIE)).toEqual({ from: true, to: true });
    // Recours entre deux compagnies : inchangé (côté par compagnie, même pour un compte « Agence »).
    expect(recoursSides(recours('EN_ATTENTE', { to: 'SAA', fromAgency: undefined, toAgency: undefined }), AGENCE_B)).toEqual({ from: true, to: false });
  });

  it('actions : B accepte ou s’oppose, A abandonne ou conteste ; jamais l’inverse', () => {
    expect(visibleRecoursActions(recours('EN_ATTENTE'), AGENCE_B)).toEqual(['accepter', 'opposer']);
    expect(visibleRecoursActions(recours('EN_ATTENTE'), AGENCE_A)).toEqual([]);
    expect(visibleRecoursActions(recours('EN_ATTENTE'), AGENCE_TIERCE)).toEqual([]);
    expect(visibleRecoursActions(recours('OPPOSITION'), AGENCE_A)).toEqual(['abandonner_recours', 'contester']);
    expect(visibleRecoursActions(recours('OPPOSITION'), AGENCE_B)).toEqual([]);
    expect(visibleRecoursActions(recours('CONTESTATION'), AGENCE_B)).toEqual(['accepter_contestation', 'transmettre_commission']);
    expect(visibleRecoursActions(recours('CONTESTATION'), AGENCE_A)).toEqual([]);
    // Avis expert 01/12 : seules les agences agissent ; le compte « Compagnie » garde les deux côtés pour l'affichage
    // (fil neutre) mais n'accomplit aucun acte d'un côté tenu par une agence.
    expect(visibleRecoursActions(recours('EN_ATTENTE'), COMPAGNIE)).toEqual([]);
    expect(visibleRecoursActions(recours('OPPOSITION'), COMPAGNIE)).toEqual([]);
    expect(visibleRecoursActions(recours('CONTESTATION'), COMPAGNIE)).toEqual([]);
  });

  it('avis expert 01/12 : recours entre deux compagnies, le siège n’agit pas pour un côté tenu par une agence', () => {
    const SIEGE_SAA: MeResponse = { user: { id: 'u-saa', name: 'Corr. SAA', email: 'c@saa.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['exchange'], company: 'SAA' };
    const interCo = (state: RecoursState, overrides: Partial<RecoursItem> = {}) => recours(state, { to: 'SAA', toAgency: 'SAA-16-01', ...overrides });
    // Côté destinataire tenu par une agence SAA : le siège SAA n'accepte ni ne s'oppose.
    expect(visibleRecoursActions(interCo('EN_ATTENTE'), SIEGE_SAA)).toEqual([]);
    expect(visibleRecoursActions(interCo('CONTESTATION'), SIEGE_SAA)).toEqual([]);
    // Agence destinataire inconnue (API antérieure) : la règle par compagnie s'applique.
    expect(visibleRecoursActions(interCo('EN_ATTENTE', { toAgency: undefined }), SIEGE_SAA)).toEqual(['accepter', 'opposer']);
    // Côté demandeur tenu par une agence CAAT : le siège CAAT ne conteste ni n'abandonne ; l'agence, oui.
    expect(visibleRecoursActions(interCo('OPPOSITION'), COMPAGNIE)).toEqual([]);
    expect(visibleRecoursActions(interCo('OPPOSITION'), AGENCE_A)).toEqual(['abandonner_recours', 'contester']);
  });

  it('avis expert 01/12 : demande suspendue par un litige commun sur la responsabilité, aucune action des parties', () => {
    const dispute = { scope: 'RESPONSABILITE' as const, leadRecoursId: 'r-lead', since: '2026-12-01T08:00:00.000Z', suspended: true };
    expect(visibleRecoursActions(recours('EN_ATTENTE', { dispute }), AGENCE_B)).toEqual([]);
    expect(visibleRecoursActions(recours('OPPOSITION', { dispute }), AGENCE_A)).toEqual([]);
    // Non suspendue (demande « lead ») : actions habituelles.
    expect(visibleRecoursActions(recours('OPPOSITION', { dispute: { ...dispute, suspended: false } }), AGENCE_A)).toEqual(['abandonner_recours', 'contester']);
  });

  it('avis expert 01/12 : demande de la partie B (volet B) d’agence à agence, sides par agence', () => {
    // Demande de B (agence AG-16-02) sur le dossier de A (agence AG-31-01) : `from` = B, `to` = A.
    const voletB = recours('EN_ATTENTE', { side: 'B', fromAgency: 'AG-16-02', toAgency: 'AG-31-01' });
    expect(visibleRecoursActions(voletB, AGENCE_A)).toEqual(['accepter', 'opposer']);
    expect(visibleRecoursActions(voletB, AGENCE_B)).toEqual([]);
    expect(visibleRecoursActions(voletB, COMPAGNIE)).toEqual([]);
  });

  it('fil d’échanges : « nous » est le côté de l’agence ; compte Compagnie : convention neutre', () => {
    const t = (k: string) => k;
    const r = recours('OPPOSITION', { opposition: { raisedAt: '2026-11-25T08:00:00.000Z', reason: 'Responsabilité contestée', status: 'EN_COURS' } });
    const sides = (meSide?: 'from' | 'to') =>
      buildRecoursExchangeEvents(r, { t: t as never, motifLabels: new Map(), meCompany: 'CAAT', meSide }).map((e) => [e.key, e.side, e.tone]);
    expect(sides('to')).toEqual([
      ['annexe2', 'left', 'party'],
      ['annexe3', 'right', 'self'],
    ]);
    expect(sides()).toEqual([
      ['annexe2', 'left', 'neutral'],
      ['annexe3', 'right', 'neutral'],
    ]);
  });

  it('fiche : agence destinataire, Accepter proposé, étiquette « Recours inter-agences » et agences des deux parties', async () => {
    renderDetail(AGENCE_B, recours('EN_ATTENTE'));
    expect(await screen.findByRole('button', { name: 'Accepter' })).toBeInTheDocument();
    expect(screen.getByText('Recours inter-agences')).toHaveClass('tag', 'info');
    const parties = document.querySelector('.ex-parties') as HTMLElement;
    expect(within(parties).getByText('AG-31-01')).toBeInTheDocument();
    expect(within(parties).getByText('AG-16-02')).toBeInTheDocument();
  });

  it('fiche : agence demanderesse, ni Accepter ni Opposer sur sa propre demande', async () => {
    renderDetail(AGENCE_A, recours('EN_ATTENTE'));
    expect(await screen.findByText('Aucune action disponible dans cet état pour votre profil.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accepter' })).not.toBeInTheDocument();
  });
});
