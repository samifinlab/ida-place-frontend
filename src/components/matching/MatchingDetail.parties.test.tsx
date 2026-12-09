import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FetchRequest, mockFetchRequests, mockFetchRouter, renderWithProviders } from '@/test/render';
import { MatchItemDetail, MatchParties, MeResponse, VoletBEligibility } from '@/lib/types';
import MatchingPage from '@/app/matching/page';
import { MatchingDetail } from './MatchingDetail';

const pushMock = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  usePathname: () => '/matching',
  useRouter: () => ({ push: pushMock, replace: vi.fn(), back: vi.fn() }),
}));

/**
 * Avis expert 01/12 — fiche « Dossiers IDA » :
 *  1. bloc « Parties au sinistre » (une colonne par partie, champs retenus « Non communiqué », mention « Déclaré par
 *     la partie A ») ; absent quand le serveur ne sert pas `parties` ;
 *  2. agences A et B d'une ligne entre deux agences d'une même compagnie (liste et fiche) ;
 *  3. volet B : la partie B présente sa propre demande d'indemnisation sur le dossier de A ; client 06/12 : même widget
 *     que la partie déclarante (« Prochaine étape »), montant saisi tel quel, aucun message de refus.
 */

const PLACE: MeResponse = { user: { id: 'op', name: 'Opérateur', email: 'op@uar.dz' }, role: 'OPERATEUR_PLACE', privileges: ['matchDecide'] };
const AGENCE_SAA: MeResponse = { user: { id: 'u-saa', name: 'Agence SAA', email: 'a@saa.dz' }, role: 'AGENCE', privileges: ['matchDecide', 'insert', 'exchange'], company: 'SAA', agency: 'SAA-16-01' };

const PARTIES: MatchParties = {
  confirmed: true,
  viewerSide: 'B',
  a: { company: 'CAAT', agency: 'AG-31-01', agencyName: 'CAAT Oran Centre', assureIdentite: 'Karim Benali', police: 'POL-123', plate: '16001-120-16', canal: 'ECONSTAT', withheld: ['police'] },
  b: { company: 'SAA', agency: 'SAA-16-01', assureIdentite: 'Samia Haddad', plate: '31002-121-31', canal: 'ECONSTAT', declaredByA: true },
};

function item(overrides: Partial<MatchItemDetail> = {}): MatchItemDetail {
  return {
    id: 'm-1',
    reference: 'MAT-261201-001',
    refA: 'ECN-1',
    companyA: 'CAAT',
    plateA: '16001-120-16',
    companyB: 'SAA',
    score: 100,
    level: 'AUTO',
    status: 'CONFIRME_MANUEL',
    econstatShared: true,
    criteria: { econstatPartage: true, plaquesCroisees: true, policeCroisee: true, dateHeure: true, compagniesCroisees: true, gps: true },
    at: '2026-12-01T08:00:00.000Z',
    divergence: false,
    claimAId: 'c-a',
    ...overrides,
  };
}

function baseRoutes(me: MeResponse, detail: MatchItemDetail, pathname: string): unknown {
  if (pathname === '/api/v1/me') return me;
  if (pathname === `/api/v1/matching/${detail.id}`) return detail;
  if (pathname === `/api/v1/matching/${detail.id}/decisions`) return [];
  if (pathname === '/api/v1/matching/thresholds') return { autoThreshold: 80, confirmThreshold: 50 };
  if (pathname === '/api/v1/recours') return { page: 1, total: 0, items: [] };
  if (pathname === '/api/v1/referential/constat-circumstances') return [];
  if (pathname === '/api/v1/referential/bareme-versions') return [];
  if (pathname === '/api/v1/referential/vehicle-categories') return [];
  if (pathname === '/api/v1/referential/opposition-motifs') return [];
  if (pathname === '/api/v1/documents') return [];
  return undefined;
}

const partiesBlock = () => screen.getByRole('region', { name: 'Parties au sinistre' });

describe('Fiche « Dossiers IDA » : parties au sinistre (avis expert 01/12)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    pushMock.mockReset();
  });

  it('une colonne par partie : assuré, police, immatriculation, assureur, agence, canal ; champ retenu « Non communiqué » ; « Déclaré par la partie A »', async () => {
    const detail = item({ parties: PARTIES });
    mockFetchRouter((pathname) => baseRoutes(PLACE, detail, pathname));
    renderWithProviders(<MatchingDetail id="m-1" />);

    const block = await waitFor(partiesBlock);
    const colA = within(block).getByRole('group', { name: 'Partie A' });
    const colB = within(block).getByRole('group', { name: 'Partie B' });
    expect(within(colA).getByText('Karim Benali')).toBeInTheDocument();
    expect(within(colA).getByText('Non communiqué')).toBeInTheDocument();
    expect(within(colA).queryByText('POL-123')).not.toBeInTheDocument();
    expect(within(colA).getByText('16001-120-16')).toBeInTheDocument();
    expect(within(colA).getByText('CAAT Oran Centre')).toBeInTheDocument();
    expect(within(colA).getByText('E-constat')).toBeInTheDocument();
    expect(within(colA).getByText('Canal de déclaration')).toBeInTheDocument();
    // Côté B : déclaré par A, agence sans nom → code ; police absente → « Non renseigné ».
    expect(within(colB).getByText('Déclaré par la partie A')).toBeInTheDocument();
    expect(within(colB).getByText('Samia Haddad')).toBeInTheDocument();
    expect(within(colB).getByText('SAA-16-01')).toBeInTheDocument();
    expect(within(colA).queryByText('Déclaré par la partie A')).not.toBeInTheDocument();
    expect(within(block).getByText('Dossier confirmé par la partie B')).toBeInTheDocument();
    // Côté du lecteur.
    expect(within(colB).getByText('Votre côté')).toBeInTheDocument();
    expect(within(colA).queryByText('Votre côté')).not.toBeInTheDocument();
  });

  it('sans `parties` (lecteur non habilité, ex. Commission non saisie) : aucun bloc', async () => {
    const detail = item();
    mockFetchRouter((pathname) => baseRoutes(PLACE, detail, pathname));
    renderWithProviders(<MatchingDetail id="m-1" />);

    await waitFor(() => expect(screen.getByText('MAT-261201-001')).toBeInTheDocument());
    expect(screen.queryByText('Parties au sinistre')).not.toBeInTheDocument();
  });

  it('ligne entre deux agences d’une même compagnie : agence A et agence B sur la fiche ; plus dans la file (client 06/12)', async () => {
    const detail = item({ companyB: 'CAAT', agencyA: 'AG-31-01', agencyB: 'DG-01' });
    mockFetchRouter((pathname, url) => {
      if (pathname === '/api/v1/matching/queue/counters') return { TOUS: 1, AUTO: 1, A_CONFIRMER: 0, NON_APPARIES: 0 };
      if (pathname === '/api/v1/matching/queue') return { page: Number(url.searchParams.get('page') ?? '1'), total: 1, items: [detail] };
      return baseRoutes(PLACE, detail, pathname);
    });
    const { unmount } = renderWithProviders(<MatchingDetail id="m-1" />);
    await waitFor(() => expect(screen.getByText('Agence A : AG-31-01')).toBeInTheDocument());
    expect(screen.getByText('Agence B : DG-01')).toBeInTheDocument();
    unmount();

    renderWithProviders(<MatchingPage />);
    const row = (await screen.findByText('MAT-261201-001')).closest('tr')!;
    // Client 06/12 : cellules « Partie A / Partie B » sans étiquette d'agence (logo, immatriculation, date).
    expect(within(row).queryByText('Agence A : AG-31-01')).not.toBeInTheDocument();
    expect(within(row).queryByText('Agence B : DG-01')).not.toBeInTheDocument();
  });
});

describe('Fiche « Dossiers IDA » : volet B, demande de la partie B (avis expert 01/12, client 06/12)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    pushMock.mockReset();
  });

  const ALLOWED: VoletBEligibility = { allowed: true, shareA: 50, baremeCode: 'CAS-10' };

  function mockVoletB(eligibility: VoletBEligibility, onPost?: (req: FetchRequest) => { status?: number; body: unknown }) {
    const detail = item({ parties: PARTIES });
    const writes: FetchRequest[] = [];
    const fetchFn = mockFetchRequests((req) => {
      if (req.method === 'POST') {
        writes.push(req);
        if (req.pathname === '/api/v1/claims/c-a/volet-b') return onPost ? onPost(req) : { status: 201, body: { id: 'r-b', reference: 'REC-2026-00500', side: 'B' } };
      }
      if (req.pathname === '/api/v1/claims/c-a/volet-b') return { body: eligibility };
      const body = baseRoutes(AGENCE_SAA, detail, req.pathname);
      return body === undefined ? undefined : { body };
    });
    return { writes, fetchFn };
  }

  const nextStep = () => screen.getByRole('region', { name: 'Prochaine étape' });

  it('la partie B présente sa demande avec le widget de la partie déclarante : montant saisi envoyé tel quel', async () => {
    const { writes } = mockVoletB(ALLOWED);
    renderWithProviders(<MatchingDetail id="m-1" />);

    const widget = await screen.findByRole('region', { name: "Demande d'indemnisation" });
    expect(nextStep()).toContainElement(widget);
    expect(within(widget).getByText('Dossier éligible IDA')).toBeInTheDocument();
    expect(within(widget).getByText('Partie tierce : CAAT')).toBeInTheDocument();
    expect(within(widget).getByText('Responsabilité de notre assuré : 50 %')).toBeInTheDocument();
    // Pas de montant de dossier à reprendre ni de plafond ; ni fenêtre, ni formule, ni part de A appliquée.
    expect(within(widget).queryByText(/^Montant du dossier/)).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(/dommages × part/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Présenter notre demande d’indemnisation' })).not.toBeInTheDocument();

    const submit = within(widget).getByRole('button', { name: "Présenter la demande d'indemnisation" });
    expect(submit).toBeDisabled();
    fireEvent.change(within(widget).getByLabelText('Montant réclamé (DA)'), { target: { value: '123456,78' } });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);

    await waitFor(() => expect(writes).toHaveLength(1));
    // Client 06/12 : le montant réclamé est le montant saisi, jamais multiplié par la part de A ni divisé par 2.
    expect(writes[0]).toMatchObject({ pathname: '/api/v1/claims/c-a/volet-b', body: { amount: 123456.78 } });
    expect(writes[0].body).not.toHaveProperty('damageAmount');
    expect(await screen.findByText('Demande REC-2026-00500 présentée.')).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('refus du serveur à l’envoi (409 PART_A_NULLE) : message générique, jamais le motif du refus', async () => {
    mockVoletB(ALLOWED, () => ({ status: 409, body: { code: 'PART_A_NULLE', message: 'Part nulle' } }));
    renderWithProviders(<MatchingDetail id="m-1" />);
    const widget = await screen.findByRole('region', { name: "Demande d'indemnisation" });
    fireEvent.change(within(widget).getByLabelText('Montant réclamé (DA)'), { target: { value: '1000' } });
    fireEvent.click(within(widget).getByRole('button', { name: "Présenter la demande d'indemnisation" }));

    expect(await screen.findByText("La demande d'indemnisation n'a pas pu être enregistrée.")).toBeInTheDocument();
    expect(screen.queryByText('La part de responsabilité de A est nulle : aucune demande de la partie B n’est possible.')).not.toBeInTheDocument();
  });

  it.each([
    ['demande déjà présentée', { allowed: false, reason: 'RECOURS_EXISTANT', existingRecoursId: 'r-b' }],
    ['dossier non confirmé', { allowed: false, reason: 'DOSSIER_NON_CONFIRME' }],
    ['part de A nulle', { allowed: false, reason: 'PART_A_NULLE', shareA: 0 }],
  ] as [string, VoletBEligibility][])('%s : ni widget ni message de refus', async (_label, eligibility) => {
    const { fetchFn } = mockVoletB(eligibility);
    renderWithProviders(<MatchingDetail id="m-1" />);
    await waitFor(() => expect(fetchFn.mock.calls.some(([input]) => String(input).includes('/volet-b'))).toBe(true));
    await waitFor(partiesBlock);
    expect(screen.queryByRole('region', { name: "Demande d'indemnisation" })).not.toBeInTheDocument();
    expect(screen.queryByText('Le dossier doit d’abord être confirmé par la partie B.')).not.toBeInTheDocument();
    expect(screen.queryByText('La part de responsabilité de A est nulle : aucune demande de la partie B n’est possible.')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Ouvrir notre demande' })).not.toBeInTheDocument();
  });

  // Client 06/12 (capture) : ligne « Confirmé », « Dossier confirmé par la partie B », mais message « Le dossier doit
  // d'abord être confirmé par la partie B. » : après la confirmation, les conditions du volet B sont relues et B présente.
  it('B confirme la déclaration seule : le bloc disparaît, les conditions sont relues et le widget de demande apparaît', async () => {
    let decided = false;
    const pending = item({ status: 'A_CONFIRMER', adverseDecision: true, parties: { ...PARTIES, confirmed: false } });
    const confirmed = item({ status: 'CONFIRME_MANUEL', adverseDecision: true, parties: PARTIES });
    const writes: FetchRequest[] = [];
    mockFetchRequests((req) => {
      if (req.method === 'POST' && req.pathname === '/api/v1/matching/m-1/decide') {
        writes.push(req);
        decided = true;
        return { status: 201, body: { id: 'm-1', status: 'CONFIRME_MANUEL', decidedAt: '2026-12-06T10:00:00.000Z', decidedBy: 'Agence SAA' } };
      }
      if (req.pathname === '/api/v1/claims/c-a/volet-b') return { body: decided ? ALLOWED : { allowed: false, reason: 'DOSSIER_NON_CONFIRME' } };
      const body = baseRoutes(AGENCE_SAA, decided ? confirmed : pending, req.pathname);
      return body === undefined ? undefined : { body };
    });
    renderWithProviders(<MatchingDetail id="m-1" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Confirmer' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].body).toEqual({ action: 'confirm' });
    expect(await screen.findByRole('region', { name: "Demande d'indemnisation" })).toBeInTheDocument();
    expect(screen.queryByText('Dossier déclaré par CAAT vous désignant comme partie adverse')).not.toBeInTheDocument();
    expect(screen.queryByText('Le dossier doit d’abord être confirmé par la partie B.')).not.toBeInTheDocument();
  });

  it('dossier pas encore confirmé par B : pas de volet B (aucun appel)', async () => {
    const detail = item({ status: 'A_CONFIRMER', adverseDecision: true, parties: { ...PARTIES, confirmed: false } });
    const fetchFn = mockFetchRequests((req) => {
      const body = baseRoutes(AGENCE_SAA, detail, req.pathname);
      return body === undefined ? undefined : { body };
    });
    renderWithProviders(<MatchingDetail id="m-1" />);
    expect(await screen.findByText('En attente de confirmation par la partie B')).toBeInTheDocument();
    expect(fetchFn.mock.calls.some(([input]) => String(input).includes('/volet-b'))).toBe(false);
  });

  it('la partie A et la place ne voient pas le volet B (aucun appel)', async () => {
    const detail = item({ parties: { ...PARTIES, viewerSide: 'A' } });
    const AGENCE_CAAT: MeResponse = { ...AGENCE_SAA, company: 'CAAT', agency: 'AG-31-01' };
    const fetchFn = mockFetchRequests((req) => {
      const body = baseRoutes(AGENCE_CAAT, detail, req.pathname);
      return body === undefined ? undefined : { body };
    });
    renderWithProviders(<MatchingDetail id="m-1" />);
    await waitFor(partiesBlock);
    expect(fetchFn.mock.calls.some(([input]) => String(input).includes('/volet-b'))).toBe(false);
  });
});
