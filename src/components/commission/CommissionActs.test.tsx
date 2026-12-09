import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommissionCaseDetail } from '@/components/commission/CommissionCaseDetail';
import { CommissionCase, MeResponse } from '@/lib/types';
import { FetchRequest, mockFetchRequests, renderWithProviders } from '@/test/render';

/**
 * Incident 2026-11-09 (INC-2026-11-09-01) : actes de commission — classement sans suite (client 06/12 : un seul
 * acte, plus de quatre yeux ; validation d'un classement proposé avant le 06/12) et PV rectificatif (toujours à
 * quatre yeux : proposition `decide`, signature `pvSign`), puis téléchargement du PV rectificatif signé.
 */

const saveBlobMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/save-blob', () => ({ saveBlob: saveBlobMock }));

const PROPOSANT: MeResponse = { user: { id: 'u-a', name: 'Membre A', email: 'a@uar.dz' }, role: 'MEMBRE_COMMISSION', privileges: ['decide'] };
const SIGNATAIRE: MeResponse = { user: { id: 'u-b', name: 'Membre B', email: 'b@uar.dz' }, role: 'MEMBRE_COMMISSION', privileges: ['pvSign'] };
const AUDITEUR: MeResponse = { user: { id: 'u-c', name: 'Auditeur', email: 'c@csa.dz' }, role: 'AUDITEUR_CSA', privileges: [] };

const PV = { signedBy: 'Membre B', signedAt: '2026-11-02T10:00:00.000Z', ref: 'PV-CSC-2026-011' };

function kase(overrides: Partial<CommissionCase> = {}): CommissionCase {
  return {
    id: 'cc-1',
    reference: 'CSC-2026-011',
    recoursId: 'r-1',
    claimId: 'c-1',
    companyA: 'CAAT',
    companyB: 'SAA',
    amount: 300_000,
    motif: 'Double emploi',
    status: 'A_INSTRUIRE',
    scheduledAt: '2026-11-05T09:00:00.000Z',
    createdAt: '2026-11-01T09:00:00.000Z',
    daysOpen: 2,
    overdue: false,
    ...overrides,
  };
}

/** API simulée à état : chaque acte renvoie (et persiste) l'affaire mise à jour, relue ensuite par la fiche. */
function mockApi(me: MeResponse, initial: CommissionCase, acts: Record<string, (current: CommissionCase) => { status?: number; body: unknown }> = {}) {
  let current = initial;
  const writes: FetchRequest[] = [];
  const fetchMock = mockFetchRequests((req) => {
    if (req.pathname === '/api/v1/me') return { body: me };
    if (req.pathname === '/api/v1/commission/cases/cc-1') return { body: current };
    if (req.pathname === '/api/v1/commission/cases/cc-1/pv-rectificatif.pdf') return { body: '%PDF-1.4' };
    if (req.pathname === '/api/v1/commission/cases/cc-1/pv.pdf') return { body: '%PDF-1.4' };
    if (req.pathname === '/api/v1/documents') return { body: [] };
    if (req.method === 'POST') {
      writes.push(req);
      const act = acts[req.pathname.replace('/api/v1/commission/cases/cc-1/', '')];
      if (!act) return undefined;
      const res = act(current);
      if (!res.status || res.status < 300) current = res.body as CommissionCase;
      return res;
    }
    return undefined;
  });
  return { writes, fetchMock };
}

describe('Classement sans suite (client 06/12 : un seul acte)', () => {
  afterEach(() => vi.unstubAllGlobals());

  // Retour client 2026-11-11 : le classement sans suite est une issue du « Délibéré et décision ». Client 06/12 :
  // validé dans le même acte par son auteur, sans attente d'un second membre.
  it('classement depuis le délibéré : envoie `{motif}`, l’affaire est aussitôt classée (proposant = valideur)', async () => {
    const { writes } = mockApi(PROPOSANT, kase({ status: 'EN_DELIBERE' }), {
      classement: (c) => ({
        body: {
          ...c,
          status: 'CLASSE_SANS_SUITE',
          decidedAt: '2026-11-09T10:00:00.000Z',
          classement: { motif: 'Recours en double emploi', proposedBy: 'Membre A', proposedAt: '2026-11-09T10:00:00.000Z', validatedBy: 'Membre A', validatedAt: '2026-11-09T10:00:00.000Z' },
        },
      }),
    });
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole('radio', { name: 'Classement sans suite' }));
    const submit = screen.getByRole('button', { name: 'Classer sans suite' });
    expect(submit).toBeDisabled();
    await user.type(screen.getByLabelText(/Motivation \(obligatoire/), 'Recours en double emploi');
    await user.click(submit);

    await waitFor(() => expect(writes.map((w) => w.pathname)).toEqual(['/api/v1/commission/cases/cc-1/classement']));
    expect(writes[0].body).toEqual({ motif: 'Recours en double emploi' });
    expect(await screen.findByText('Affaire classée sans suite')).toBeInTheDocument();
    expect(screen.queryByText('Classement sans suite proposé, en attente de validation')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Valider le classement' })).not.toBeInTheDocument();
    expect(screen.queryByText(/quatre yeux/)).not.toBeInTheDocument();
  });

  it('validation (`pvSign`, autre membre) : appelle /classement/validate, l’affaire passe à « Classée sans suite »', async () => {
    const pending = kase({ status: 'EN_DELIBERE', classement: { motif: 'Recours en double emploi', proposedBy: 'Membre A', proposedAt: '2026-11-09T10:00:00.000Z' } });
    const { writes } = mockApi(SIGNATAIRE, pending, {
      'classement/validate': (c) => ({
        body: { ...c, status: 'CLASSE_SANS_SUITE', decidedAt: '2026-11-09T11:00:00.000Z', classement: { ...c.classement!, validatedBy: 'Membre B', validatedAt: '2026-11-09T11:00:00.000Z' } },
      }),
    });
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Valider le classement' }));

    await waitFor(() => expect(writes.map((w) => w.pathname)).toEqual(['/api/v1/commission/cases/cc-1/classement/validate']));
    expect(await screen.findByText('Affaire classée sans suite')).toBeInTheDocument();
    expect(screen.getAllByText('Classée sans suite').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Valider le classement' })).not.toBeInTheDocument();
    // Pas de PV initial à signer pour une affaire classée sans prononcé.
    expect(screen.queryByRole('button', { name: 'Signer le PV' })).not.toBeInTheDocument();
  });

  it('client 06/12 : classement proposé avant le 06/12, validable par son proposant, sans mention des quatre yeux', async () => {
    const pending = kase({ classement: { motif: 'x', proposedBy: 'Membre B', proposedAt: '2026-11-09T10:00:00.000Z' } });
    mockApi(SIGNATAIRE, pending);
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    expect(await screen.findByRole('button', { name: 'Valider le classement' })).toBeInTheDocument();
    expect(screen.queryByText(/quatre yeux/)).not.toBeInTheDocument();
  });

  it('sans privilège : aucun bloc d’action de classement', async () => {
    mockApi(AUDITEUR, kase({ classement: { motif: 'x', proposedBy: 'Membre A', proposedAt: '2026-11-09T10:00:00.000Z' } }));
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    await screen.findByText('Pièces jointes (PV de commission)');
    expect(screen.queryByRole('button', { name: 'Valider le classement' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Classer sans suite' })).not.toBeInTheDocument();
  });
});

describe('Client 06/12 — PV signé au prononcé, pièces réservées à la Commission', () => {
  afterEach(() => vi.unstubAllGlobals());

  const MEMBRE: MeResponse = { user: { id: 'u-m', name: 'Membre M', email: 'm@uar.dz' }, role: 'MEMBRE_COMMISSION', privileges: ['decide', 'pvSign'] };

  it('prononcé : le bloc PV montre le PV signé (référence, signataire, date, téléchargement), sans « Signer le PV » ni règle des quatre yeux', async () => {
    mockApi(MEMBRE, kase({ status: 'PRONONCE', decision: { outcome: 'RECOURS_FONDE', motif: 'Pièces conformes' }, decidedAt: PV.signedAt, pv: PV }));
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    expect(await screen.findByText(/PV-CSC-2026-011/)).toBeInTheDocument();
    expect(screen.getByText(/Signé par Membre B/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Télécharger le PV (PDF)' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Signer le PV' })).not.toBeInTheDocument();
    expect(screen.queryByText(/autre membre que l’auteur du prononcé/)).not.toBeInTheDocument();
  });

  it('avant le prononcé : la note dit que le PV sera signé automatiquement ; aucun bouton de signature', async () => {
    mockApi(MEMBRE, kase({ status: 'EN_DELIBERE' }));
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    expect(await screen.findByText(/Le PV est signé automatiquement au prononcé de la décision/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Signer le PV' })).not.toBeInTheDocument();
  });

  it('affaire prononcée avant le 06/12 (PV non signé) : « Signer le PV » reste offert, sans quatre yeux', async () => {
    const { writes } = mockApi(MEMBRE, kase({ status: 'PRONONCE', decision: { outcome: 'RECOURS_FONDE' }, decidedAt: PV.signedAt }), {
      'pv-sign': (c) => ({ body: { ...c, pv: { ...PV, signedBy: 'Membre M' } } }),
    });
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    const user = userEvent.setup();
    expect(await screen.findByText(/signez son PV pour clore le recours/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Signer le PV' }));
    await waitFor(() => expect(writes.map((w) => w.pathname)).toEqual(['/api/v1/commission/cases/cc-1/pv-sign']));
    expect(await screen.findByText(/Signé par Membre M/)).toBeInTheDocument();
  });

  it.each([
    ['Agence', { user: { id: 'u-ag', name: 'Agence SAA', email: 'ag@saa.dz' }, role: 'AGENCE', privileges: ['exchange'], company: 'SAA' } as MeResponse],
    ['Compagnie', { user: { id: 'u-co', name: 'Compagnie SAA', email: 'co@saa.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['refedit'], company: 'SAA' } as MeResponse],
  ])('compte %s : pas de bloc « Pièces jointes (PV de commission) » (dépôt réservé à la Commission)', async (_label, me) => {
    mockApi(me, kase({ status: 'PRONONCE', decision: { outcome: 'RECOURS_FONDE' }, pv: PV }));
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    expect(await screen.findByText(/PV-CSC-2026-011/)).toBeInTheDocument();
    expect(screen.queryByText('Pièces jointes (PV de commission)')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Déposer la pièce' })).not.toBeInTheDocument();
  });

  it('membre de la Commission : le bloc « Pièces jointes (PV de commission) » reste affiché', async () => {
    mockApi(MEMBRE, kase({ status: 'EN_DELIBERE' }));
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    expect(await screen.findByText('Pièces jointes (PV de commission)')).toBeInTheDocument();
  });
});

describe('PV rectificatif (quatre yeux)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('proposition (`decide`) sur un prononcé au PV signé : envoie `{motif}` à /rapport', async () => {
    const decided = kase({ status: 'PRONONCE', decision: { outcome: 'RECOURS_FONDE' }, decidedAt: '2026-11-02T09:00:00.000Z', pv: PV });
    const { writes } = mockApi(PROPOSANT, decided, {
      rapport: (c) => ({ body: { ...c, rapport: { motif: 'Recours en double emploi', proposedBy: 'Membre A', proposedAt: '2026-11-09T10:00:00.000Z' } } }),
    });
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    const user = userEvent.setup();

    const submit = await screen.findByRole('button', { name: 'Proposer un PV rectificatif' });
    expect(submit).toBeDisabled();
    await user.type(document.getElementById('rapport-motif')!, 'Recours en double emploi');
    await user.click(submit);

    await waitFor(() => expect(writes.map((w) => w.pathname)).toEqual(['/api/v1/commission/cases/cc-1/rapport']));
    expect(writes[0].body).toEqual({ motif: 'Recours en double emploi' });
    expect(await screen.findByText('PV rectificatif proposé, en attente de signature')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Signer le PV rectificatif' })).not.toBeInTheDocument();
  });

  it('pas de proposition avant le PV signé', async () => {
    mockApi(PROPOSANT, kase({ status: 'PRONONCE', decision: { outcome: 'RECOURS_FONDE' } }));
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    await screen.findByText('Pièces jointes (PV de commission)');
    expect(screen.queryByRole('button', { name: 'Proposer un PV rectificatif' })).not.toBeInTheDocument();
  });

  it('signature (`pvSign`) : affaire « Prononcé rapporté », puis téléchargement du PV rectificatif sous sa référence ; le PV initial reste téléchargeable', async () => {
    const pending = kase({
      status: 'PRONONCE',
      decision: { outcome: 'RECOURS_FONDE' },
      decidedAt: '2026-11-02T09:00:00.000Z',
      pv: PV,
      rapport: { motif: 'Recours en double emploi', proposedBy: 'Membre A', proposedAt: '2026-11-09T10:00:00.000Z' },
    });
    const { writes, fetchMock } = mockApi(SIGNATAIRE, pending, {
      'rapport/sign': (c) => ({
        body: { ...c, status: 'RAPPORTE', rapport: { ...c.rapport!, ref: 'PVR-CSC-2026-011', signedBy: 'Membre B', signedAt: '2026-11-09T11:00:00.000Z', sanctionsRapportees: ['s-1'] } },
      }),
    });
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Signer le PV rectificatif' }));
    await waitFor(() => expect(writes.map((w) => w.pathname)).toEqual(['/api/v1/commission/cases/cc-1/rapport/sign']));
    expect(await screen.findByText('Prononcé rapporté par PV rectificatif')).toBeInTheDocument();
    expect(screen.getAllByText('Prononcé rapporté').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Télécharger le PV rectificatif (PDF)' }));
    await waitFor(() => expect(saveBlobMock).toHaveBeenCalledWith(expect.any(Blob), 'PVR-CSC-2026-011.pdf'));
    expect(fetchMock.mock.calls.some(([input]) => String(input).endsWith('/commission/cases/cc-1/pv-rectificatif.pdf'))).toBe(true);

    // Le PV initial (mention « rapporté » dans le PDF) reste téléchargeable.
    saveBlobMock.mockClear();
    await user.click(screen.getByRole('button', { name: 'Télécharger le PV (PDF)' }));
    await waitFor(() => expect(saveBlobMock).toHaveBeenCalledWith(expect.any(Blob), 'PV-CSC-2026-011.pdf'));
  });

  it('affaire RAPPORTE : le téléchargement du PV rectificatif est ouvert à un lecteur sans privilège', async () => {
    mockApi(
      AUDITEUR,
      kase({ status: 'RAPPORTE', decision: { outcome: 'RECOURS_FONDE' }, pv: PV, rapport: { motif: 'x', proposedBy: 'Membre A', proposedAt: '2026-11-09T10:00:00.000Z', ref: 'PVR-1', signedBy: 'Membre B', signedAt: '2026-11-09T11:00:00.000Z' } }),
    );
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    expect(await screen.findByRole('button', { name: 'Télécharger le PV rectificatif (PDF)' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Signer le PV rectificatif' })).not.toBeInTheDocument();
  });
});

/** Q3b, avis expert 30/11 — déport : un membre dont la compagnie est partie consulte l'affaire, sans aucune action. */
describe('Déport d’un membre de la Commission', () => {
  afterEach(() => vi.unstubAllGlobals());

  const MEMBRE_SAA: MeResponse = {
    user: { id: 'u-saa', name: 'Membre SAA', email: 'saa@uar.dz' },
    role: 'MEMBRE_COMMISSION',
    privileges: ['decide', 'pvSign', 'sanction', 'penaltyOrder'],
    representedCompany: 'SAA',
  };

  it('« Vous êtes déporté (votre compagnie est partie) » ; délibéré, décision et classement masqués', async () => {
    mockApi(MEMBRE_SAA, kase({ status: 'A_INSTRUIRE', deporte: true }));
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);

    expect(await screen.findByText('Vous êtes déporté (votre compagnie est partie)')).toBeInTheDocument();
    expect(screen.getByText(/vous ne délibérez, ne prononcez ni ne signez/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mettre en délibéré' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: 'Classement sans suite' })).not.toBeInTheDocument();
  });

  it('prononcé à signer : le bouton de signature du PV et le PV rectificatif restent masqués ; sans déport, ils réapparaissent', async () => {
    const decided = kase({ status: 'PRONONCE', decision: { outcome: 'RECOURS_FONDE', motif: 'Pièces conformes' }, decidedAt: '2026-11-02T09:00:00.000Z' });
    mockApi(MEMBRE_SAA, { ...decided, deporte: true });
    const first = renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    expect(await screen.findByText('Vous êtes déporté (votre compagnie est partie)')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Signer le PV' })).not.toBeInTheDocument();
    first.unmount();
    vi.unstubAllGlobals();

    mockApi({ ...MEMBRE_SAA, representedCompany: 'UAR' }, decided);
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    expect(await screen.findByRole('button', { name: 'Signer le PV' })).toBeInTheDocument();
    expect(screen.queryByText('Vous êtes déporté (votre compagnie est partie)')).not.toBeInTheDocument();
  });

  it('403 DEPORT_COMMISSION (déport découvert au moment d’agir) : message traduit', async () => {
    mockApi(MEMBRE_SAA, kase({ status: 'A_INSTRUIRE' }), {
      deliberate: () => ({ status: 403, body: { code: 'DEPORT_COMMISSION', message: 'x' } }),
    });
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Mettre en délibéré' }));
    expect(await screen.findByText('Vous êtes déporté sur ce dossier : votre compagnie est partie. Un autre membre de la Commission doit agir.')).toBeInTheDocument();
  });
});

// Avis expert 06/12 (validé par le client) : PV de l'affaire classée, réouverture par PV rectificatif (quatre yeux).
describe('Affaire classée sans suite : PV de classement et réouverture (avis expert 06/12)', () => {
  afterEach(() => vi.unstubAllGlobals());

  const classed = (overrides: Partial<CommissionCase> = {}) =>
    kase({
      status: 'CLASSE_SANS_SUITE',
      decidedAt: '2026-11-20T09:30:00.000Z',
      classement: { motif: 'Doublon', proposedBy: 'Membre A', proposedAt: '2026-11-20T09:30:00.000Z', validatedBy: 'Membre A', validatedAt: '2026-11-20T09:30:00.000Z' },
      reouvertureJusquau: new Date(Date.now() + 90 * 86_400_000).toISOString(),
      ...overrides,
    });

  it('PV de classement téléchargeable ; réouverture proposée avec motif (`decide`)', async () => {
    const { writes } = mockApi(PROPOSANT, classed(), {
      rapport: (c) => ({ body: { ...c, rapport: { motif: 'Demande motivée de CAAT', proposedBy: 'Membre A', proposedAt: '2026-12-06T10:00:00.000Z', reouverture: true } } }),
    });
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Télécharger le PV de classement (PDF)' }));
    await waitFor(() => expect(saveBlobMock).toHaveBeenCalledWith(expect.anything(), 'PV-CSC-2026-011.pdf'));
    expect(screen.getByRole('heading', { name: 'Réouverture de l’affaire' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Motif'), 'Demande motivée de CAAT');
    await user.click(screen.getByRole('button', { name: 'Proposer la réouverture' }));
    await waitFor(() => expect(writes.map((w) => w.pathname)).toEqual(['/api/v1/commission/cases/cc-1/rapport']));
    expect(writes[0].body).toEqual({ motif: 'Demande motivée de CAAT' });
    expect(await screen.findByText('Réouverture proposée')).toBeInTheDocument();
  });

  it('signature par un autre membre (`pvSign`) : l’affaire rouverte affiche le PV rectificatif', async () => {
    const pending = classed({ rapport: { motif: 'Demande motivée', proposedBy: 'Membre A', proposedAt: '2026-12-06T10:00:00.000Z', reouverture: true } });
    const { writes } = mockApi(SIGNATAIRE, pending, {
      'rapport/sign': (c) => ({
        body: { ...c, status: 'A_INSTRUIRE', decidedAt: undefined, reouvertureJusquau: undefined, rapport: { ...c.rapport!, ref: 'PV-CSC-2026-011-R1', signedBy: 'Membre B', signedAt: '2026-12-06T11:00:00.000Z' } },
      }),
    });
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Signer le PV rectificatif de réouverture' }));
    await waitFor(() => expect(writes.map((w) => w.pathname)).toEqual(['/api/v1/commission/cases/cc-1/rapport/sign']));
    expect(await screen.findByText('Affaire rouverte par PV rectificatif')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Télécharger le PV rectificatif de réouverture (PDF)' })).toBeInTheDocument();
  });

  it('délai de réouverture échu : aucun formulaire, date limite affichée', async () => {
    mockApi(PROPOSANT, classed({ reouvertureJusquau: '2026-05-20T09:30:00.000Z' }));
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    expect(await screen.findByText(/Le délai de réouverture est échu depuis le 20\/05\/2026/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Proposer la réouverture' })).not.toBeInTheDocument();
  });
});
