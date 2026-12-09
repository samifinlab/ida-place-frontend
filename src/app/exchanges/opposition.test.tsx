import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MeResponse, OppositionMotif, RecoursItem } from '@/lib/types';
import { FetchRequest, mockFetchRequests, renderWithProviders } from '@/test/render';
import { ExchangeDetail } from '@/components/exchanges/ExchangeDetail';

/**
 * Fiche recours (`/exchanges/[id]`) — action « opposer » (décision PO §1,
 * arbitrage Tech Lead) : catalogue sans motif admis → motif libre +
 * attestation obligatoire « pas une non-déclaration » ; motifs admis → liste
 * déroulante obligatoire, motif interdit visible mais grisé. `reasonCode`
 * n'est envoyé qu'avec un motif choisi.
 */

const ME: MeResponse = { user: { id: 'u-corr', name: 'Correspondant', email: 'c@saa.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['exchange'], company: 'SAA' };

const RECOURS: RecoursItem = {
  id: 'r-1',
  reference: 'REC-2026-00296',
  claimId: 'c-1',
  from: 'CAAT',
  to: 'SAA',
  state: 'EN_ATTENTE',
  requestSentAt: new Date().toISOString(),
  amount: 150_000,
  timer: { timerType: 'SILENCE_ART10', deadlineAt: new Date(Date.now() + 5 * 86_400_000).toISOString(), remainingDays: 5, expired: false },
  createdAt: new Date().toISOString(),
};

const NON_DECLARATION: OppositionMotif = {
  code: 'NON_DECLARATION',
  label: 'Non-déclaration du sinistre',
  forbidden: true,
  status: 'SAISI',
  createdBy: 'system:seed',
  createdAt: '2026-10-18T00:00:00.000Z',
  requiresText: false,
};
const MONTANT_CONTESTE: OppositionMotif = { ...NON_DECLARATION, code: 'MONTANT_CONTESTE', label: 'Montant contesté', forbidden: false, status: 'VALIDE_UAR', createdBy: 'u-op' };
const PIECE_MANQUANTE: OppositionMotif = { ...NON_DECLARATION, code: 'PIECE_MANQUANTE', label: 'Pièce manquante', forbidden: false, status: 'SAISI', createdBy: 'u-op' };
// Annexe 3 (Art. 11, décision Product Owner 2026-10-26) : deux motifs catégorisés, l'un exigeant une précision écrite.
const ACCIDENT_EXCLU: OppositionMotif = { ...NON_DECLARATION, code: 'ACCIDENT_EXCLU', label: 'Accident exclu', forbidden: false, status: 'VALIDE_UAR', createdBy: 'system:seed-convention-annexe3', category: 'INAPPLICATION_CONVENTION' };
const DESACCORD_CAS_BAREME: OppositionMotif = {
  ...NON_DECLARATION,
  code: 'DESACCORD_CAS_BAREME',
  label: 'Désaccord sur le cas du barème à appliquer',
  forbidden: false,
  status: 'VALIDE_UAR',
  createdBy: 'system:seed-convention-annexe3',
  category: 'DESACCORD_BAREME',
  requiresText: true,
};

function mockApi(motifs: OppositionMotif[], recours: RecoursItem = RECOURS) {
  const writes: FetchRequest[] = [];
  mockFetchRequests((req) => {
    if (req.method === 'POST') {
      writes.push(req);
      return { body: { id: recours.id, state: 'OPPOSITION', timer: recours.timer, transitionedAt: new Date().toISOString() } };
    }
    if (req.pathname === '/api/v1/me') return { body: ME };
    if (req.pathname === `/api/v1/recours/${recours.id}`) return { body: recours };
    if (req.pathname === '/api/v1/referential/opposition-motifs') return { body: motifs };
    if (req.pathname === '/api/v1/documents') return { body: [] };
    return undefined;
  });
  return writes;
}

async function openOpposition() {
  renderWithProviders(<ExchangeDetail id="r-1" />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Formuler une opposition' }));
  return { user, group: await screen.findByRole('group', { name: 'Formuler une opposition' }) };
}

describe('Fiche recours (/exchanges/[id]) — opposition motivée (décision PO §1)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Retour client 2026-11-11 : décision APRÈS le fil d'échanges et les pièces ; « Accepter » en
  // couleur primaire ; plus de champ « Motif (optionnel) » — un motif n'est demandé qu'à l'opposition.
  it('décision placée après le fil et les pièces, « Accepter » en primaire, aucun champ motif hors opposition', async () => {
    const writes = mockApi([MONTANT_CONTESTE]);
    renderWithProviders(<ExchangeDetail id="r-1" />);
    const user = userEvent.setup();

    const accept = await screen.findByRole('button', { name: 'Accepter' });
    expect(accept).toHaveClass('btn-primary');
    expect(screen.getByRole('button', { name: 'Formuler une opposition' })).toHaveClass('btn-outline');
    expect(screen.queryByLabelText('Motif (optionnel)')).not.toBeInTheDocument();

    const thread = screen.getByRole('heading', { name: 'Fil d’échanges inter-compagnies' });
    const attachments = screen.getByText('Pièces jointes');
    // DOCUMENT_POSITION_FOLLOWING (4) : le bouton suit le fil et les pièces dans la page.
    expect(thread.compareDocumentPosition(accept) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(attachments.compareDocumentPosition(accept) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    await user.click(accept);
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].body).toEqual({ action: 'accepter' });
  });

  it('sans motif admis au catalogue : motif libre et case obligatoire, sans `reasonCode`', async () => {
    const writes = mockApi([NON_DECLARATION]);
    const { user, group } = await openOpposition();

    await waitFor(() => expect(within(group).getByRole('checkbox', { name: "Cette opposition n'est pas motivée par une non-déclaration" })).toBeInTheDocument());
    expect(within(group).queryByRole('combobox')).not.toBeInTheDocument();
    const confirm = within(group).getByRole('button', { name: "Confirmer l'opposition" });
    expect(confirm).toBeDisabled();

    // Retour client 2026-11-08 : le motif libre est saisi DANS le formulaire d'opposition (zone de
    // texte), le champ « Motif (optionnel) » du dessus étant masqué pendant ce formulaire.
    expect(screen.queryByLabelText('Motif (optionnel)')).not.toBeInTheDocument();
    await user.type(within(group).getByLabelText('Motif'), 'Responsabilité contestée');
    await user.click(within(group).getByRole('checkbox'));
    expect(confirm).toBeEnabled();
    await user.click(confirm);

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].pathname).toBe('/api/v1/recours/r-1/transition');
    expect(writes[0].body).toEqual({ action: 'opposer', reason: 'Responsabilité contestée' });
  });

  it('un motif seulement saisi (non validé UAR) ne suffit pas : attestation conservée', async () => {
    mockApi([PIECE_MANQUANTE, NON_DECLARATION]);
    const { group } = await openOpposition();

    await waitFor(() => expect(within(group).getByRole('checkbox')).toBeInTheDocument());
    expect(within(group).queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('catalogue indisponible : même repli (motif libre + attestation)', async () => {
    const writes: FetchRequest[] = [];
    mockFetchRequests((req) => {
      if (req.method === 'POST') {
        writes.push(req);
        return { body: { id: 'r-1', state: 'OPPOSITION', timer: RECOURS.timer, transitionedAt: new Date().toISOString() } };
      }
      if (req.pathname === '/api/v1/me') return { body: ME };
      if (req.pathname === '/api/v1/recours/r-1') return { body: RECOURS };
      if (req.pathname === '/api/v1/documents') return { body: [] };
      return undefined; // /referential/opposition-motifs → 404
    });
    const { group } = await openOpposition();

    await waitFor(() => expect(within(group).getByRole('checkbox')).toBeInTheDocument());
    expect(within(group).queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('avec des motifs admis : liste obligatoire, motif interdit grisé, `reasonCode` envoyé', async () => {
    const writes = mockApi([MONTANT_CONTESTE, PIECE_MANQUANTE, NON_DECLARATION]);
    const { user, group } = await openOpposition();

    const select = await within(group).findByRole('combobox', { name: "Motif d'opposition (obligatoire)" });
    expect(within(select).getByRole('option', { name: 'Pièce manquante (en attente de validation UAR)' })).toBeDisabled();
    expect(select).toBeRequired();
    expect(within(group).queryByRole('checkbox')).not.toBeInTheDocument();

    const forbidden = within(select).getByRole('option', { name: /^Non-déclaration du sinistre \(Interdit/ });
    expect(forbidden).toBeDisabled();
    expect(within(select).getByRole('option', { name: 'Montant contesté' })).toBeEnabled();

    const confirm = within(group).getByRole('button', { name: "Confirmer l'opposition" });
    expect(confirm).toBeDisabled();
    await user.selectOptions(select, 'MONTANT_CONTESTE');
    expect(confirm).toBeEnabled();
    await user.click(confirm);

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].body).toEqual({ action: 'opposer', reasonCode: 'MONTANT_CONTESTE' });
  });

  it('digitalisation de l’Annexe 3 : les motifs catégorisés sont groupés par bloc du formulaire officiel, précision écrite exigée quand le motif le prévoit', async () => {
    const writes = mockApi([ACCIDENT_EXCLU, DESACCORD_CAS_BAREME, NON_DECLARATION]);
    const { user, group } = await openOpposition();

    const select = await within(group).findByRole('combobox', { name: "Motif d'opposition (obligatoire)" });
    const inapplicationGroup = within(select).getByRole('group', { name: 'Inapplication de la convention IDA' });
    expect(within(inapplicationGroup).getByRole('option', { name: 'Accident exclu' })).toBeInTheDocument();
    const desaccordGroup = within(select).getByRole('group', { name: 'Désaccord sur le cas du barème à appliquer' });
    expect(within(desaccordGroup).getByRole('option', { name: 'Désaccord sur le cas du barème à appliquer' })).toBeInTheDocument();

    const confirm = within(group).getByRole('button', { name: "Confirmer l'opposition" });

    // Retour client 2026-11-08 : une seule liste déroulante ; pas de champ de précision tant que le
    // motif n'en exige pas.
    await user.selectOptions(select, 'ACCIDENT_EXCLU');
    expect(confirm).toBeEnabled();
    expect(within(group).queryByLabelText(/Précision du motif/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Motif (optionnel)')).not.toBeInTheDocument();

    // Motif exigeant une précision (Art. 11, « argumentation obligatoire ») : zone de texte affichée,
    // bloqué tant qu'elle est vide.
    await user.selectOptions(select, 'DESACCORD_CAS_BAREME');
    const precision = within(group).getByLabelText(/Précision du motif/);
    expect(precision.tagName).toBe('TEXTAREA');
    expect(confirm).toBeDisabled();
    await user.type(precision, 'Le cas n°3 s’applique, pas le n°7');
    expect(confirm).toBeEnabled();
    await user.click(confirm);

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].body).toEqual({ action: 'opposer', reasonCode: 'DESACCORD_CAS_BAREME', reason: 'Le cas n°3 s’applique, pas le n°7' });
  });

  it('les autres actions restent directes (pas de formulaire d’opposition pour « Accepter »)', async () => {
    const writes = mockApi([MONTANT_CONTESTE]);
    renderWithProviders(<ExchangeDetail id="r-1" />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Accepter' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].body).toEqual({ action: 'accepter' });
    expect(screen.queryByRole('group', { name: 'Formuler une opposition' })).not.toBeInTheDocument();
  });

  it('affiche le libellé du motif choisi dans le fil d’échanges (Annexe 3)', async () => {
    mockApi([MONTANT_CONTESTE, NON_DECLARATION], {
      ...RECOURS,
      state: 'OPPOSITION',
      opposition: { raisedAt: new Date().toISOString(), reasonCode: 'MONTANT_CONTESTE', reason: 'Devis surévalué', status: 'EN_COURS' },
    });
    renderWithProviders(<ExchangeDetail id="r-1" />);

    expect(await screen.findByText('Montant contesté : Devis surévalué')).toBeInTheDocument();
  });
});
