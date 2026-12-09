import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClaimColumnDef, ClaimRevisionView, ClaimView, DocumentView, MeResponse } from '@/lib/types';
import { FetchRequest, mockFetchRequests, renderWithProviders } from '@/test/render';
import { DossierDetail } from '@/components/dossier/DossierDetail';

/**
 * Rectification d'un dossier importé (avis de l'expert métier 2026-11-09, lot 1) dans la fiche
 * dossier : bouton « Rectifier », catégories proposées selon l'état, rectification appliquée ou
 * transmise pour visa, blocages d'un 409, historique des versions (champ masqué pour l'adverse).
 * Retour client 2026-11-17 : la fiche est une page (`/dossiers/[id]`, `DossierDetail`), le bouton
 * est dans la carte d'en-tête, l'historique dans sa propre carte et le formulaire dans une fenêtre.
 */

const CORRESPONDANT_CAAT: MeResponse = { user: { id: 'u-caat', name: 'Correspondant CAAT', email: 'c@caat.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['insert', 'exchange'], company: 'CAAT' };
const CORRESPONDANT_SAA: MeResponse = { user: { id: 'u-saa', name: 'Correspondant SAA', email: 'c@saa.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['insert', 'exchange'], company: 'SAA' };
const COMMISSION: MeResponse = { user: { id: 'u-com', name: 'Membre commission', email: 'm@uar.dz' }, role: 'MEMBRE_COMMISSION', privileges: ['decide'] };

const DOC_ID = '5b1f0c3e-0000-4000-8000-0000000000d1';

const COLUMNS: ClaimColumnDef[] = [
  { index: 2, key: 'dateDeclaration', label: 'Date de déclaration', group: 'IDENTIFICATION', type: 'date' },
  { index: 5, key: 'territoire', label: 'Territoire', group: 'IDENTIFICATION', type: 'enum', enumValues: ['ALGERIE', 'ETRANGER'] },
  { index: 28, key: 'montantExpertise', label: 'Montant expertisé (DA)', group: 'ELIGIBILITE', type: 'number' },
  { index: 44, key: 'assureAIdentite', label: 'Identité assuré A', group: 'ELIGIBILITE', type: 'string' },
  { index: 32, key: 'responsabiliteDeclareeA', label: 'Responsabilité déclarée A (%)', group: 'ELIGIBILITE', type: 'number' },
  { index: 46, key: 'telephoneAssureA', label: 'Téléphone assuré A', group: 'ELIGIBILITE', type: 'string' },
  { index: 11, key: 'gpsLat', label: 'GPS latitude', group: 'IDENTIFICATION', type: 'number' },
  { index: 27, key: 'montantEstime', label: 'Montant estimé (DA)', group: 'ELIGIBILITE', type: 'number' },
];

const DOCS: DocumentView[] = [
  { id: DOC_ID, filename: 'pv-expertise.pdf', contentType: 'application/pdf', sizeBytes: 2048, uploadedBy: 'c@caat.dz', uploadedAt: '2026-09-12T00:00:00.000Z', url: 'https://storage.example/d', category: 'PV_EXPERTISE' },
];

function claim(overrides: Partial<ClaimView> = {}): ClaimView {
  return {
    id: 'clm-1',
    numEconstat: 'ECO-2026-001',
    company: 'CAAT',
    counterpartyCompany: 'SAA',
    accidentDate: '2026-09-10',
    wilaya: '16',
    estimatedAmount: 180_000,
    expertAmount: 120_000,
    state: 'A_APPARIER',
    createdAt: '2026-09-11T08:00:00.000Z',
    eligibilityVerdict: 'ELIGIBLE_IDA',
    ...overrides,
  };
}

function revision(overrides: Partial<ClaimRevisionView> = {}): ClaimRevisionView {
  return {
    id: 'rev-1',
    claimId: 'clm-1',
    status: 'APPLIQUEE',
    version: 1,
    changes: [{ field: 'montantExpertise', category: 'C3b', before: 100000, after: 120000 }],
    motif: 'ERREUR_SAISIE',
    requestedBy: 'Correspondant CAAT',
    requestedByRole: 'CORRESPONDANT_IDA',
    requestedAt: '2026-11-09T09:00:00.000Z',
    ...overrides,
  };
}

interface Handlers {
  history?: () => ClaimRevisionView[];
  rectify?: (body: unknown) => { status?: number; body: unknown };
  upload?: () => { status?: number; body: unknown };
  documents?: () => DocumentView[];
}

function mockApi(me: MeResponse, c: ClaimView, h: Handlers = {}) {
  const requests: FetchRequest[] = [];
  mockFetchRequests((req) => {
    requests.push(req);
    if (req.pathname === '/api/v1/me') return { body: me };
    if (req.method === 'POST') {
      if (req.pathname === '/api/v1/claims/clm-1/rectifications' && h.rectify) return h.rectify(req.body);
      if (req.pathname === '/api/v1/documents/upload' && h.upload) return h.upload();
      return undefined;
    }
    if (req.pathname === '/api/v1/claims') return { body: { page: 1, total: 1, items: [c] } };
    if (req.pathname === '/api/v1/claims/clm-1') return { body: c };
    if (req.pathname === '/api/v1/claims/clm-1/rectifications') return { body: h.history ? h.history() : [] };
    if (req.pathname === '/api/v1/claims/import/columns/v2') return { body: COLUMNS };
    if (req.pathname === '/api/v1/referential/companies') return { body: { page: 1, total: 0, items: [] } };
    if (req.pathname === '/api/v1/documents' && req.url.searchParams.get('claimId') === 'clm-1') return { body: h.documents ? h.documents() : DOCS };
    return undefined;
  });
  return requests;
}

/** Fiche en page entière : rendue, fiche et historique chargés (`GET /me` l'est aussi, au montage). */
async function openDetail() {
  renderWithProviders(<DossierDetail id="clm-1" />);
  await screen.findByRole('heading', { level: 1, name: 'ECO-2026-001' });
  await screen.findByRole('region', { name: 'Historique des versions' });
  return document.body;
}

/** Le bouton « Rectifier » de la carte d'en-tête ouvre la fenêtre « Rectifier le dossier ». */
async function openForm(page: HTMLElement) {
  fireEvent.click(await within(page).findByRole('button', { name: 'Rectifier' }));
  return screen.findByRole('dialog', { name: 'Rectifier le dossier' });
}

describe('Fiche dossier — bouton « Rectifier »', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('visible pour la compagnie déclarante disposant du privilège insert', async () => {
    mockApi(CORRESPONDANT_CAAT, claim());
    const page = await openDetail();
    expect(await within(page).findByRole('button', { name: 'Rectifier' })).toBeInTheDocument();
  });

  it.each([
    ['la compagnie adverse', CORRESPONDANT_SAA, claim()],
    ['un rôle de place', COMMISSION, claim()],
    ['un rôle compagnie sans le privilège insert', { ...CORRESPONDANT_CAAT, privileges: ['exchange'] }, claim()],
    ['un dossier annulé', CORRESPONDANT_CAAT, claim({ state: 'ANNULE' })],
  ])('masqué pour %s', async (_label, me, c) => {
    mockApi(me, c);
    const page = await openDetail();
    await within(page).findByText('Aucune rectification sur ce dossier.');
    expect(within(page).queryByRole('button', { name: 'Rectifier' })).not.toBeInTheDocument();
  });
});

describe('Fiche dossier — formulaire de rectification', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('dossier sans recours : champs du formulaire et du canevas actuels seulement (retour client 29/11) ; jamais l’identité', async () => {
    mockApi(CORRESPONDANT_CAAT, claim());
    const form = await openForm(await openDetail());

    const select = within(form).getByLabelText('Champ à rectifier');
    const groups = within(select)
      .getAllByRole('group')
      .map((g) => g.getAttribute('label'));
    expect(groups).toEqual(['Données de l’assuré', 'Éligibilité', 'Montants', 'Responsabilité', 'Appariement', 'Procédure (visa et pièce exigés)']);
    expect(within(select).getByRole('option', { name: 'Montant expertisé (DA)' })).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: 'Responsabilité déclarée A (%)' })).toBeInTheDocument();
    expect(within(select).queryByRole('option', { name: 'numEconstat' })).not.toBeInTheDocument();
    // Colonnes retirées du formulaire : plus proposées (téléphone, GPS, montant estimé, observations, canal, etc.).
    for (const gone of ['Téléphone assuré A', 'GPS latitude', 'Montant estimé (DA)', 'observationsIda', 'canalDeclaration', 'exclusions', 'piecesFournies', 'garantieA', 'expertDesigne', 'dateExpertise', 'dateDemandeRecours']) {
      expect(within(select).queryByRole('option', { name: gone })).not.toBeInTheDocument();
    }
    // La voie pour un champ d'identité est expliquée.
    expect(within(form).getByText(/annulation à quatre yeux \(motif « Erreur de saisie »\)/)).toBeInTheDocument();
    expect(within(form).queryByText(/seules les données de l’assuré restent rectifiables/)).not.toBeInTheDocument();
    // Sans recours : ni encadré d'avertissement ni encadré « cadenas » (maquette sans recours).
    expect(within(form).queryByText('Un recours est ouvert ou réglé sur ce dossier')).not.toBeInTheDocument();
    expect(within(form).queryByText('Le n° e-constat et les compagnies ne se rectifient pas')).not.toBeInTheDocument();
  });

  // Lot 2 : sous recours (ouvert ou réglé), éligibilité et montants deviennent une demande ; clés et dates de procédure gelées.
  it.each(['EN_RECOURS', 'REGLE'] as const)('dossier %s : données de l’assuré, éligibilité et montants (demande) ; ni appariement ni procédure', async (state) => {
    mockApi(CORRESPONDANT_CAAT, claim({ state }));
    const form = await openForm(await openDetail());

    const select = within(form).getByLabelText('Champ à rectifier');
    expect(
      within(select)
        .getAllByRole('group')
        .map((g) => g.getAttribute('label')),
    ).toEqual(['Données de l’assuré', 'Éligibilité', 'Montants', 'Responsabilité']);
    expect(within(select).getByRole('option', { name: 'Montant expertisé (DA)' })).toBeInTheDocument();
    expect(within(select).queryByRole('option', { name: 'Date de déclaration' })).not.toBeInTheDocument();
    // Retour client 29/11 : l'encadré orangé garde seulement son titre et sa phrase ; ni liste à puces, ni encadré « cadenas ».
    expect(within(form).getByText('Un recours est ouvert ou réglé sur ce dossier')).toBeVisible();
    expect(within(form).getByText('Rectifier l’éligibilité ou un montant devient une demande.')).toBeVisible();
    const callout = within(form).getByText('Un recours est ouvert ou réglé sur ce dossier').closest('.rect-callout') as HTMLElement;
    expect(callout.querySelector('ul, li')).toBeNull();
    for (const gone of ['Baisse de montant', 'Toute autre demande', 'Clés d’appariement et dates de procédure', 'Dossier qui deviendrait hors IDA', 'En opposition ou contestation', 'En commission']) {
      expect(within(form).queryByText(gone)).not.toBeInTheDocument();
    }
    expect(within(form).queryByText(/seule une décision de la commission \(PV cité\)/)).not.toBeInTheDocument();
    expect(within(form).queryByText('Le n° e-constat et les compagnies ne se rectifient pas')).not.toBeInTheDocument();
    expect(form.querySelector('.rect-callout-lock')).toBeNull();
    expect(within(form).queryByText(/visa de la place, donné par une autre personne que vous/)).not.toBeInTheDocument();
    expect(within(form).queryByText(/seules les données de l’assuré restent rectifiables/)).not.toBeInTheDocument();
  });

  // Retour client 2026-11-17 : l'aide existante (règle du visa, voie de correction de l'identité) est dans l'infobulle
  // de l'icône « i » (`InfoTip`), repliée par défaut ; sous recours, les règles restent visibles dans les encadrés.
  it('aide : repliée par défaut, affichée au clic sur « i » (retours 22/11 : plus de visa de la place)', async () => {
    mockApi(CORRESPONDANT_CAAT, claim());
    const form = await openForm(await openDetail());
    const user = userEvent.setup();

    const info = within(form).getByRole('button', { name: 'Informations sur la rectification' });
    const help = within(form).getByRole('tooltip', { hidden: true });
    expect(info).toHaveAttribute('aria-expanded', 'false');
    expect(help).not.toBeVisible();
    expect(help).not.toHaveTextContent(/visa de la place/);
    expect(help).toHaveTextContent(/annulation à quatre yeux/);
    await user.click(info);
    expect(info).toHaveAttribute('aria-expanded', 'true');
    expect(help).toBeVisible();
    await user.click(info);
    expect(help).not.toBeVisible();
  });

  it('sous recours : l’infobulle ne donne plus la règle du visa hors recours (l’encadré orangé la remplace)', async () => {
    mockApi(CORRESPONDANT_CAAT, claim({ state: 'EN_RECOURS' }));
    const form = await openForm(await openDetail());
    const help = within(form).getByRole('tooltip', { hidden: true });
    expect(help).not.toHaveTextContent(/donné par une autre personne que vous/);
    expect(help).toHaveTextContent(/annulation à quatre yeux/);
  });

  it('fenêtre : en-tête de la maquette (titre, n° e-constat, fermer), compteur et carte de champ', async () => {
    mockApi(CORRESPONDANT_CAAT, claim());
    const form = await openForm(await openDetail());
    const user = userEvent.setup();

    expect(within(form).getByRole('heading', { level: 2, name: 'Rectifier le dossier' })).toBeInTheDocument();
    expect(within(form).getByText('ECO-2026-001')).toHaveClass('mono');
    expect(within(form).getByText('0 champs choisis')).toBeInTheDocument();
    await user.selectOptions(within(form).getByLabelText('Champ à rectifier'), 'montantExpertise');
    expect(within(form).getByText('1 champ choisi')).toBeInTheDocument();
    const card = within(form).getByRole('group', { name: 'Montant expertisé (DA)' });
    // Valeur actuelle en lecture seule (montant en DA) → nouvelle valeur avec l'unité.
    expect(within(card).getByText('Montant expertisé')).toBeInTheDocument();
    expect(within(card).getByText(/^120\s000 DA$/)).toBeInTheDocument();
    expect(within(card).getByText('DA')).toBeInTheDocument();
    await user.selectOptions(within(form).getByLabelText('Champ à rectifier'), 'territoire');
    expect(within(form).getByText('2 champs choisis')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Retirer : Montant expertisé (DA)' }));
    expect(within(form).queryByRole('group', { name: 'Montant expertisé (DA)' })).not.toBeInTheDocument();
    expect(within(form).getByText('1 champ choisi')).toBeInTheDocument();

    // « Annuler » (pied) et le bouton rond « Fermer » referment la fenêtre sans envoi ; elle se rouvre vide.
    await user.click(within(form).getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const again = await openForm(document.body);
    expect(within(again).getByText('0 champs choisis')).toBeInTheDocument();
    // Bouton rond de l'en-tête de la maquette (la barre de titre standard du `Modal` est masquée par `dossier.css`).
    const close = within(again)
      .getAllByRole('button', { name: 'Fermer' })
      .find((el) => el.classList.contains('rect-modal-close')) as HTMLElement;
    await user.click(close);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('envoi en cours : Annuler, la croix, Échap et « Rectifier » sont inactifs ; les blocages du back restent affichés', async () => {
    mockApi(CORRESPONDANT_CAAT, claim(), {
      rectify: () => ({ status: 409, body: { code: 'PIECE_REQUISE', message: 'x', details: { blocking: [{ code: 'PIECE_REQUISE', message: 'Pièce exigée.' }] } } }),
    });
    // L'envoi reste en attente jusqu'à `release()` : on observe la fenêtre pendant l'envoi.
    const base = globalThis.fetch;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST' && String(input).endsWith('/claims/clm-1/rectifications')) await gate;
      return base(input, init);
    });
    const page = await openDetail();
    const form = await openForm(page);
    const user = userEvent.setup();

    await user.selectOptions(within(form).getByLabelText('Champ à rectifier'), 'montantExpertise');
    const input = within(form).getByLabelText('Nouvelle valeur : Montant expertisé (DA)');
    await user.clear(input);
    await user.type(input, '130000');
    await user.selectOptions(within(form).getByLabelText('Motif'), 'ERREUR_SAISIE');
    await user.click(within(form).getByRole('button', { name: 'Envoyer la rectification' }));

    const cancel = within(form).getByRole('button', { name: 'Annuler' });
    const close = within(form)
      .getAllByRole('button', { name: 'Fermer' })
      .find((el) => el.classList.contains('rect-modal-close')) as HTMLElement;
    await waitFor(() => expect(cancel).toBeDisabled());
    expect(close).toBeDisabled();
    expect(within(form).getByRole('button', { name: 'Envoyer la rectification' })).toBeDisabled();
    // La barre de titre standard du `Modal` (masquée par la feuille de style) et Échap n'y peuvent rien non plus.
    fireEvent.click(within(form).getAllByRole('button', { name: 'Fermer' }).find((el) => el !== close) as HTMLElement);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Rectifier le dossier' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rectifier' })).toBeDisabled();

    release();
    // Refus du back : la fenêtre reste ouverte, avec la liste des blocages ; elle redevient fermable.
    expect(await within(form).findByText('Rectification refusée (1)')).toBeInTheDocument();
    expect(within(form).getByText(/Pièce exigée\./)).toBeInTheDocument();
    await waitFor(() => expect(cancel).toBeEnabled());
    expect(screen.getByRole('button', { name: 'Rectifier' })).toBeEnabled();
    await user.click(cancel);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('pièce justificative déposée depuis la fenêtre : catégorie exigée, pièce aussitôt jointe à l’envoi', async () => {
    const NEW_DOC = '5b1f0c3e-0000-4000-8000-0000000000d2';
    let uploaded = false;
    const requests = mockApi(CORRESPONDANT_CAAT, claim(), {
      upload: () => {
        uploaded = true;
        return { body: { id: NEW_DOC, filename: 'pv-police.pdf', contentType: 'application/pdf', sizeBytes: 10, url: 'https://storage.example/n' } };
      },
      documents: () => (uploaded ? [{ ...DOCS[0], id: NEW_DOC, filename: 'pv-police.pdf', category: 'PV_POLICE_GENDARMERIE' }] : []),
      rectify: () => ({ body: revision({ id: 'rev-9', status: 'A_VALIDER', version: undefined, visaReasons: ['dates de procédure ou expertise'] }) }),
    });
    const form = await openForm(await openDetail());
    const user = userEvent.setup();

    expect(await within(form).findByText('Aucune pièce n’est déposée sur ce dossier. Déposez-en une ici pour la joindre à la rectification.')).toBeInTheDocument();
    await user.click(within(form).getByRole('button', { name: 'Déposer une pièce' }));
    // Même limite que le dépôt d'une pièce de preuve du dossier.
    expect(within(form).getByText('PDF, JPEG, PNG, WEBP · 5 Mo max par fichier')).toBeInTheDocument();
    const deposit = within(form).getByRole('button', { name: 'Déposer' });
    expect(deposit).toBeDisabled();
    await user.upload(within(form).getByLabelText('Fichier'), new File(['%PDF'], 'pv-police.pdf', { type: 'application/pdf' }));
    expect(deposit).toBeDisabled(); // catégorie manquante
    await user.selectOptions(within(form).getByLabelText('Catégorie de la pièce'), 'PV_POLICE_GENDARMERIE');
    await user.click(deposit);

    expect(await screen.findByText('Pièce déposée et jointe à la rectification.')).toBeInTheDocument();
    await waitFor(() => expect(within(form).getByLabelText('Pièce justificative')).toHaveValue(NEW_DOC));
    const sent = vi.mocked(fetch).mock.calls.find(([u, init]) => String(u).endsWith('/documents/upload') && init?.method === 'POST')?.[1]?.body as FormData | undefined;
    expect(sent?.get('claimId')).toBe('clm-1');
    expect(sent?.get('category')).toBe('PV_POLICE_GENDARMERIE');

    await user.selectOptions(within(form).getByLabelText('Champ à rectifier'), 'dateDeclaration');
    fireEvent.change(within(form).getByLabelText('Nouvelle valeur : Date de déclaration'), { target: { value: '2026-09-12' } });
    await user.selectOptions(within(form).getByLabelText('Motif'), 'PIECE_RECUE');
    await user.click(within(form).getByRole('button', { name: 'Envoyer la rectification' }));
    const posts = () => requests.filter((r) => r.method === 'POST' && r.pathname === '/api/v1/claims/clm-1/rectifications');
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0].body).toEqual({ changes: { dateDeclaration: '2026-09-12' }, motif: 'PIECE_RECUE', documentId: NEW_DOC });
  });

  it.each(['REJETE', 'FORCLOS'] as const)('dossier %s : seules les données de l’assuré sont proposées', async (state) => {
    mockApi(CORRESPONDANT_CAAT, claim({ state }));
    const form = await openForm(await openDetail());

    const select = within(form).getByLabelText('Champ à rectifier');
    expect(
      within(select)
        .getAllByRole('group')
        .map((g) => g.getAttribute('label')),
    ).toEqual(['Données de l’assuré']);
    expect(within(select).getByRole('option', { name: 'Identité assuré A' })).toBeInTheDocument();
    expect(within(select).queryByRole('option', { name: 'Montant expertisé (DA)' })).not.toBeInTheDocument();
    expect(within(form).getByText(/seules les données de l’assuré restent rectifiables/)).toBeInTheDocument();
  });

  it('rectification appliquée : corps envoyé, toast « appliquée (version N) », fiche et historique relus', async () => {
    let applied = false;
    const requests = mockApi(CORRESPONDANT_CAAT, claim(), {
      history: () => (applied ? [revision({ id: 'rev-2', version: 2, changes: [{ field: 'montantExpertise', category: 'C3b', before: 120000, after: 140000 }], motif: 'RAPPORT_EXPERTISE' }), revision()] : [revision()]),
      rectify: () => {
        applied = true;
        return { body: revision({ id: 'rev-2', version: 2, motif: 'RAPPORT_EXPERTISE' }) };
      },
    });
    const user = userEvent.setup();
    const page = await openDetail();
    const form = await openForm(page);

    await user.selectOptions(within(form).getByLabelText('Champ à rectifier'), 'montantExpertise');
    // Valeur actuelle : la dernière version appliquée (120000), reprise dans la nouvelle valeur.
    const input = within(form).getByLabelText('Nouvelle valeur : Montant expertisé (DA)');
    expect(input).toHaveValue('120000');
    const submit = within(form).getByRole('button', { name: 'Envoyer la rectification' });
    expect(submit).toBeDisabled(); // motif manquant

    await user.clear(input);
    await user.type(input, '140000');
    await user.selectOptions(within(form).getByLabelText('Motif'), 'RAPPORT_EXPERTISE');
    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);

    const posts = () => requests.filter((r) => r.method === 'POST');
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0].pathname).toBe('/api/v1/claims/clm-1/rectifications');
    expect(posts()[0].body).toEqual({ changes: { montantExpertise: '140000' }, motif: 'RAPPORT_EXPERTISE' });
    expect(await screen.findByText('Rectification appliquée (version 2).')).toBeInTheDocument();
    // Lot 2 : l'issue reste expliquée dans la fiche (carte d'en-tête) après l'envoi ; la fenêtre est refermée.
    const outcome = await within(page).findByText('Rectification appliquée directement (version 2).');
    expect(outcome.closest('.dd-head')).not.toBeNull();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Invalidation de `['claims']` : la fiche et l'historique sont relus.
    const history = within(page).getByRole('region', { name: 'Historique des versions' });
    expect(await within(history).findByRole('article', { name: 'Version 2' })).toBeInTheDocument();
    const gets = (path: string) => requests.filter((r) => r.method === 'GET' && r.pathname === path).length;
    expect(gets('/api/v1/claims/clm-1/rectifications')).toBeGreaterThanOrEqual(2);
    expect(gets('/api/v1/claims/clm-1')).toBeGreaterThanOrEqual(2);
  });

  it('transmise pour visa : date de procédure avec pièce, corps envoyé, toast avec les raisons', async () => {
    const requests = mockApi(CORRESPONDANT_CAAT, claim(), {
      rectify: () => ({ body: revision({ id: 'rev-3', version: undefined, status: 'A_VALIDER', changes: [{ field: 'dateDeclaration', category: 'C3e', before: null, after: '2026-09-12' }], motif: 'PIECE_RECUE', documentId: DOC_ID, visaReasons: ['dates de procédure ou expertise'] }) }),
    });
    const user = userEvent.setup();
    const form = await openForm(await openDetail());

    await user.selectOptions(within(form).getByLabelText('Champ à rectifier'), 'dateDeclaration');
    expect(within(form).getByText('Non affichée sur la fiche')).toBeInTheDocument();
    fireEvent.change(within(form).getByLabelText('Nouvelle valeur : Date de déclaration'), { target: { value: '2026-09-12' } });
    await user.selectOptions(within(form).getByLabelText('Motif'), 'PIECE_RECUE');
    // Visa annoncé ; la pièce est exigée avant l'envoi.
    // Retours 22/11 (choix b) : plus de visa de la place — aucune note « attendra le visa » avant l'envoi.
    expect(within(form).queryByText(/attendra le visa de la place/)).not.toBeInTheDocument();
    const submit = within(form).getByRole('button', { name: 'Envoyer la rectification' });
    expect(submit).toBeDisabled();
    await within(form).findByRole('option', { name: /pv-expertise\.pdf/ });
    await user.selectOptions(within(form).getByLabelText('Pièce justificative'), DOC_ID);
    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);

    await waitFor(() => expect(requests.filter((r) => r.method === 'POST')).toHaveLength(1));
    expect(requests.find((r) => r.method === 'POST')?.body).toEqual({ changes: { dateDeclaration: '2026-09-12' }, motif: 'PIECE_RECUE', documentId: DOC_ID });
    expect(await screen.findByText('Rectification transmise pour visa : dates de procédure ou expertise.')).toBeInTheDocument();
    expect(await screen.findByText('Rectification soumise au visa de la place, donné par une autre personne que vous : dates de procédure ou expertise.')).toBeInTheDocument();
  });

  it('lot 2 — demande soumise à l’adverse : compagnie et échéance expliquées après l’envoi', async () => {
    const requests = mockApi(CORRESPONDANT_CAAT, claim({ state: 'EN_RECOURS' }), {
      rectify: () => ({
        body: revision({
          id: 'rev-4',
          version: undefined,
          status: 'A_ACCEPTER_ADVERSE',
          changes: [{ field: 'montantExpertise', category: 'C3b', before: 120000, after: 150000 }],
          motif: 'RAPPORT_EXPERTISE',
          visaReasons: ['demande acceptée par la compagnie adverse, recours ouvert'],
          adverseCompany: 'SAA',
          adverseDeadline: '2026-11-19T12:00:00.000Z',
        }),
      }),
    });
    const user = userEvent.setup();
    const page = await openDetail();
    const form = await openForm(page);

    await user.selectOptions(within(form).getByLabelText('Champ à rectifier'), 'montantExpertise');
    const input = within(form).getByLabelText('Nouvelle valeur : Montant expertisé (DA)');
    await user.clear(input);
    await user.type(input, '150000');
    await user.selectOptions(within(form).getByLabelText('Motif'), 'RAPPORT_EXPERTISE');
    await user.click(within(form).getByRole('button', { name: 'Envoyer la rectification' }));

    await waitFor(() => expect(requests.filter((r) => r.method === 'POST')).toHaveLength(1));
    expect(await screen.findByText('Demande transmise à la compagnie adverse SAA (réponse attendue avant le 19/11/2026).')).toBeInTheDocument();
    const outcome = await within(page).findByText(/Demande soumise à la compagnie adverse SAA : elle doit l’accepter au plus tard le 19\/11\/2026, puis la place la visera/);
    expect(outcome.closest('.note')).toHaveClass('warn');
  });

  it('lot 2 — 409 sous recours : codes propres (champ gelé, désistement, commission, période clôturée)', async () => {
    mockApi(CORRESPONDANT_CAAT, claim({ state: 'EN_RECOURS' }), {
      rectify: () => ({
        status: 409,
        body: {
          code: 'DESISTEMENT_REQUIS',
          message: 'x',
          details: {
            blocking: [
              { code: 'DESISTEMENT_REQUIS', message: 'Le dossier deviendrait hors IDA alors qu’un recours est ouvert.' },
              { code: 'DECISION_COMMISSION_REQUISE', message: 'Recours en commission.' },
              { code: 'PERIODE_CLOTUREE', message: 'Règlement compris dans une période clôturée (trimestre 2026-Q3).' },
              { code: 'CHAMP_GELE_RECOURS', message: '« dateAccident » est gelé depuis l’ouverture du recours.' },
            ],
          },
        },
      }),
    });
    const user = userEvent.setup();
    const form = await openForm(await openDetail());

    await user.selectOptions(within(form).getByLabelText('Champ à rectifier'), 'territoire');
    await user.selectOptions(within(form).getByLabelText('Nouvelle valeur : Territoire'), 'ETRANGER');
    await user.selectOptions(within(form).getByLabelText('Motif'), 'ERREUR_SAISIE');
    await user.click(within(form).getByRole('button', { name: 'Envoyer la rectification' }));

    const title = await within(form).findByText('Rectification refusée (4)');
    const note = title.closest('.note') as HTMLElement;
    expect(within(note).getByText(/passez par le désistement du recours/)).toBeInTheDocument();
    expect(within(note).getByText(/seule une décision de la commission permet la rectification/)).toBeInTheDocument();
    expect(within(note).getByText(/réglé dans une période clôturée : le règlement est définitif et se régularise/)).toBeInTheDocument();
    expect(within(note).getByText(/Champ gelé tant que le recours est ouvert/)).toBeInTheDocument();
    // Toast : libellé du premier code (aussi en tête de la liste des blocages).
    await waitFor(() => expect(screen.getAllByText(/Le dossier deviendrait hors IDA alors qu’un recours est ouvert : passez par le désistement/)).toHaveLength(2));
  });

  it('motif « Autre » : explication d’au moins 20 caractères exigée et transmise', async () => {
    const requests = mockApi(CORRESPONDANT_CAAT, claim(), { rectify: () => ({ body: revision({ status: 'A_VALIDER', version: undefined, visaReasons: ['motif « Autre »'] }) }) });
    const user = userEvent.setup();
    const form = await openForm(await openDetail());

    await user.selectOptions(within(form).getByLabelText('Champ à rectifier'), 'assureAIdentite');
    await user.type(within(form).getByLabelText('Nouvelle valeur : Identité assuré A'), 'Meriem Belaid');
    await user.selectOptions(within(form).getByLabelText('Motif'), 'AUTRE');
    const submit = within(form).getByRole('button', { name: 'Envoyer la rectification' });
    await user.type(within(form).getByLabelText('Explication (obligatoire, 20 caractères au moins)'), 'Trop court');
    expect(within(form).getByText('Le motif « Autre » exige une explication d’au moins 20 caractères.')).toBeInTheDocument();
    expect(submit).toBeDisabled();
    await user.type(within(form).getByLabelText('Explication (obligatoire, 20 caractères au moins)'), ' : homonyme corrigé');
    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);

    await waitFor(() => expect(requests.filter((r) => r.method === 'POST')).toHaveLength(1));
    expect(requests.find((r) => r.method === 'POST')?.body).toEqual({ changes: { assureAIdentite: 'Meriem Belaid' }, motif: 'AUTRE', motifText: 'Trop court : homonyme corrigé' });
  });

  it('409 : la liste des blocages (`details.blocking`) s’affiche', async () => {
    mockApi(CORRESPONDANT_CAAT, claim(), {
      rectify: () => ({
        status: 409,
        body: {
          code: 'RECTIFICATION_GELEE',
          message: 'Rectification gelée.',
          details: {
            blocking: [
              { code: 'RECTIFICATION_GELEE', message: 'Un recours est ouvert : les champs substantiels ne se rectifient plus directement.' },
              { code: 'PIECE_REQUISE', message: 'Une pièce justificative déposée sur le dossier est exigée pour cette rectification.' },
            ],
          },
        },
      }),
    });
    const user = userEvent.setup();
    const form = await openForm(await openDetail());

    await user.selectOptions(within(form).getByLabelText('Champ à rectifier'), 'montantExpertise');
    await user.selectOptions(within(form).getByLabelText('Motif'), 'ERREUR_SAISIE');
    const input = within(form).getByLabelText('Nouvelle valeur : Montant expertisé (DA)');
    await user.clear(input);
    await user.type(input, '130000');
    await user.click(within(form).getByRole('button', { name: 'Envoyer la rectification' }));

    const title = await within(form).findByText('Rectification refusée (2)');
    const note = title.closest('.note') as HTMLElement;
    expect(within(note).getByText(/Un recours est ouvert : les champs substantiels/)).toBeInTheDocument();
    expect(within(note).getByText('Une pièce justificative déposée sur le dossier est exigée pour cette rectification.')).toBeInTheDocument();
    // Le formulaire reste ouvert pour corriger la demande.
    expect(within(form).getByRole('button', { name: 'Envoyer la rectification' })).toBeInTheDocument();
  });

  it('400 VALEUR_INVALIDE : la liste `details.errors` s’affiche', async () => {
    mockApi(CORRESPONDANT_CAAT, claim(), {
      rectify: () => ({ status: 400, body: { code: 'VALEUR_INVALIDE', message: 'Valeur invalide.', details: { errors: ['Montant expertisé (DA) : nombre attendu.'] } } }),
    });
    const user = userEvent.setup();
    const form = await openForm(await openDetail());

    await user.selectOptions(within(form).getByLabelText('Champ à rectifier'), 'montantExpertise');
    await user.selectOptions(within(form).getByLabelText('Motif'), 'ERREUR_SAISIE');
    const input = within(form).getByLabelText('Nouvelle valeur : Montant expertisé (DA)');
    await user.clear(input);
    await user.type(input, 'abc');
    await user.click(within(form).getByRole('button', { name: 'Envoyer la rectification' }));

    expect(await within(form).findByText('Valeurs invalides (1)')).toBeInTheDocument();
    expect(within(form).getByText('Montant expertisé (DA) : nombre attendu.')).toBeInTheDocument();
  });
});

describe('Fiche dossier — historique des versions', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('compagnie adverse : champ de l’assuré « masqué », champs substantiels avant → après, visa, verdict et état', async () => {
    mockApi(CORRESPONDANT_SAA, claim(), {
      history: () => [
        revision({
          id: 'rev-3',
          version: 3,
          changes: [
            { field: 'assureAIdentite', category: 'C2', masked: true },
            { field: 'montantExpertise', category: 'C3b', before: 100000, after: 140000 },
          ],
          motif: 'DEMANDE_ASSURE',
          visaReasons: ['le dossier devient éligible IDA'],
          verdictBefore: 'HORS_IDA',
          verdictAfter: 'ELIGIBLE_IDA',
          stateBefore: 'HORS_IDA',
          stateAfter: 'A_APPARIER',
          validatedBy: 'Admin UAR',
          decidedAt: '2026-11-09T11:00:00.000Z',
        }),
        revision({ id: 'rev-r', version: undefined, status: 'REJETEE', rejectReason: 'Pièce illisible', validatedBy: 'Admin UAR' }),
      ],
    });
    const page = await openDetail();
    const history = within(page).getByRole('region', { name: 'Historique des versions' });

    // Retours 23/11 : frise — en-tête « N rectifications », la plus récente dépliée et « Actuelle ».
    expect(within(history).getByText('2 rectifications')).toBeInTheDocument();
    const v3 = await within(history).findByRole('article', { name: 'Version 3' });
    expect(within(v3).getByRole('button', { name: /Version 3/ })).toHaveAttribute('aria-expanded', 'true');
    expect(within(v3).getByText('Appliquée')).toBeInTheDocument();
    expect(within(v3).getByText('Actuelle')).toBeInTheDocument();
    expect(within(v3).getByText('Identité assuré A')).toBeInTheDocument();
    expect(within(v3).getByText('donnée de l’assuré (masquée)')).toBeInTheDocument();
    // Avant barré → après.
    expect(within(v3).getByText('100000').tagName).toBe('DEL');
    expect(within(v3).getByText('140000').tagName).toBe('INS');
    expect(within(v3).getByText('Demande de l’assuré')).toBeInTheDocument();
    expect(within(v3).getByText('Correspondant CAAT')).toBeInTheDocument();
    // Q3, avis expert 30/11 : rôle prédéfini « Compagnie » (code CORRESPONDANT_IDA).
    expect(within(v3).getByText('Compagnie')).toBeInTheDocument();
    expect(within(v3).getByText('CC')).toBeInTheDocument();
    expect(within(v3).getByText('Aucune')).toBeInTheDocument();
    expect(within(v3).getByText(/^Admin UAR · /)).toBeInTheDocument();
    expect(within(v3).getByText('le dossier devient éligible IDA')).toBeInTheDocument();
    expect(within(v3).getByText('Hors IDA → Éligible IDA')).toBeInTheDocument();
    expect(within(v3).getByText('Hors IDA → À apparier')).toBeInTheDocument();

    // Version plus ancienne : repliée (résumé des champs), dépliée au clic.
    const rejected = within(history).getByRole('article', { name: 'Version' });
    const toggle = within(rejected).getByRole('button', { name: /Sans numéro/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(rejected).getByText('Rejetée')).toBeInTheDocument();
    expect(within(rejected).queryByText('Pièce illisible')).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(within(rejected).getByText('Pièce illisible')).toBeInTheDocument();
    // Pied de frise : version initiale.
    expect(within(history).getByText('Version initiale')).toBeInTheDocument();
    // L'adverse ne rectifie pas le dossier d'une autre compagnie.
    expect(within(page).queryByRole('button', { name: 'Rectifier' })).not.toBeInTheDocument();
  });

  it('lot 2 — statuts de l’adverse : en attente (échéance), refusée (motif, réponse datée), expirée ; alertes fraude', async () => {
    mockApi(CORRESPONDANT_CAAT, claim({ state: 'EN_RECOURS' }), {
      history: () => [
        revision({ id: 'rev-a', version: undefined, status: 'A_ACCEPTER_ADVERSE', adverseCompany: 'SAA', adverseDeadline: '2026-11-19T12:00:00.000Z', requestedAt: '2026-11-09T12:00:00.000Z' }),
        revision({
          id: 'rev-r',
          version: undefined,
          status: 'REFUSEE_ADVERSE',
          adverseCompany: 'SAA',
          adverseDeadline: '2026-11-18T12:00:00.000Z',
          adverseResponse: 'REFUSEE',
          adverseDecidedBy: 'Correspondant SAA',
          adverseDecidedAt: '2026-11-09T11:00:00.000Z',
          adverseReason: 'Expertise contestée',
          requestedAt: '2026-11-08T12:00:00.000Z',
        }),
        revision({ id: 'rev-e', version: undefined, status: 'EXPIREE', adverseCompany: 'SAA', adverseResponse: 'EXPIREE', adverseDecidedAt: '2026-11-07T00:00:00.000Z', requestedAt: '2026-10-20T12:00:00.000Z' }),
        revision({ id: 'rev-1', version: 1, signals: ['MONTANT_SOUS_PLAFOND'], validatedBy: 'Admin UAR', decidedAt: '2026-10-01T10:00:00.000Z', requestedAt: '2026-10-01T09:00:00.000Z' }),
      ],
    });
    const page = await openDetail();
    const history = within(page).getByRole('region', { name: 'Historique des versions' });
    const articles = await within(history).findAllByRole('article');
    expect(articles).toHaveLength(4);
    const [waiting, refused, expired, applied] = articles;
    // Retours 23/11 : la version en attente reste dépliée ; les autres se déplient au clic.
    for (const a of [refused, expired, applied]) fireEvent.click(within(a).getByRole('button', { expanded: false }));

    expect(within(waiting).getByText('En attente de l’adverse')).toBeInTheDocument();
    expect(within(waiting).getByText('SAA')).toBeInTheDocument();
    expect(within(waiting).getByText('Échéance de la réponse de l’adverse')).toBeInTheDocument();
    expect(within(waiting).getByText('Après l’acceptation de l’adverse')).toBeInTheDocument();

    expect(within(refused).getByText('Refusée par l’adverse')).toBeInTheDocument();
    expect(within(refused).getByText(/^Refusée · Correspondant SAA · /)).toBeInTheDocument();
    expect(within(refused).getByText('Expertise contestée')).toBeInTheDocument();
    expect(within(refused).getByText('Sans objet')).toBeInTheDocument();

    expect(within(expired).getByText('Expirée (silence de l’adverse)')).toBeInTheDocument();
    expect(within(expired).getByText(/^Expirée \(silence au-delà du délai\) · /)).toBeInTheDocument();

    expect(within(applied).getByText('Alertes fraude')).toBeInTheDocument();
    expect(within(applied).getByText('Montant ramené sous le plafond')).toBeInTheDocument();
  });
});
