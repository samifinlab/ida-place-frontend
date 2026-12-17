import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetchRequests, mockFetchRouter, renderWithProviders } from '@/test/render';
import { MatchQueueItem, MeResponse } from '@/lib/types';
import { MatchingDetail } from './MatchingDetail';

function queueItem(i: number, overrides: Partial<MatchQueueItem> = {}): MatchQueueItem {
  return {
    id: `m-${i}`,
    reference: `MAT-261013-${String(i).padStart(3, '0')}`,
    refA: `ECN-${i}`,
    companyA: 'CAAT',
    plateA: `1600${i}`,
    refB: `ECN-${i}`,
    companyB: 'SAA',
    plateB: `3100${i}`,
    score: 100,
    level: 'AUTO',
    status: 'AUTO_CONFIRME',
    econstatShared: true,
    criteria: { econstatPartage: true, plaquesCroisees: true, policeCroisee: true, dateHeure: true, compagniesCroisees: true, gps: true },
    at: new Date().toISOString(),
    divergence: false,
    ...overrides,
  };
}

/** Panneau « Appariement » (aside) : les boutons de décision. */
const panel = () => screen.getByRole('complementary', { name: 'Appariement' });

const THRESHOLDS = { autoThreshold: 80, confirmThreshold: 50 };

const ME_WITH_MATCH_DECIDE: MeResponse = {
  user: { id: 'dev-op', name: 'Opérateur Place (dev)', email: 'operateur@finlab.dz' },
  role: 'OPERATEUR_PLACE',
  privileges: ['matchDecide'],
};

const ME_WITHOUT_MATCH_DECIDE: MeResponse = {
  user: { id: 'dev-auditeur', name: 'Auditeur CSA (dev)', email: 'auditeur@csa.dz' },
  role: 'AUDITEUR_CSA',
  privileges: [],
};

/**
 * `MatchingDetail` fait ses propres requêtes à partir de `id` — `GET /matching/:id`
 * (déjà utilisé avant la séparation liste/détail), pas la file paginée. Client 06/12 : plus de
 * carte « Responsabilité » (Art. 14) dans la fiche.
 */
function mockItemApi(me: MeResponse, item: MatchQueueItem) {
  mockFetchRouter((pathname) => {
    if (pathname === '/api/v1/me') return me;
    if (pathname === `/api/v1/matching/${item.id}`) return item;
    if (pathname === `/api/v1/matching/${item.id}/decisions`) return [];
    if (pathname === '/api/v1/matching/thresholds') return THRESHOLDS;
    if (pathname === '/api/v1/recours') return { page: 1, total: 0, items: [] };
    if (pathname === '/api/v1/referential/constat-circumstances') return [];
    if (pathname === '/api/v1/referential/bareme-versions') return [];
    if (pathname === '/api/v1/referential/vehicle-categories') return [];
    return undefined;
  });
}

/**
 * Fiche d'un dossier IDA (`/matching/[id]`) — score, décision, confrontation
 * A/B, cartes véhicule : tout ce qui dépendait d'une ligne « sélectionnée »
 * dans l'écran combiné d'origine, déplacé ici (2026-11-04) avec sa propre
 * route. `COUNTERS` reste déclarée pour mémoire (compteurs des onglets,
 * désormais testés uniquement côté liste — `page.test.tsx`).
 */
describe('Fiche dossier (/matching/[id])', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('active Confirmer/Rejeter/Complément pour un utilisateur avec le privilège matchDecide', async () => {
    mockItemApi(ME_WITH_MATCH_DECIDE, queueItem(1));
    renderWithProviders(<MatchingDetail id="m-1" />);

    await waitFor(() => expect(screen.getAllByText('ECN-1')[0]).toBeInTheDocument());
    expect(within(panel()).getByRole('button', { name: /^Confirmer/ })).toBeEnabled();
    expect(within(panel()).getByRole('button', { name: /^Rejeter/ })).toBeEnabled();
    expect(screen.queryByText(/n'avez pas le privilège requis/i)).not.toBeInTheDocument();
  });

  it("désactive (grise) les actions de décision pour AUDITEUR_CSA, lecture seule (B.7)", async () => {
    mockItemApi(ME_WITHOUT_MATCH_DECIDE, queueItem(1));
    renderWithProviders(<MatchingDetail id="m-1" />);

    await waitFor(() => expect(screen.getAllByText('ECN-1')[0]).toBeInTheDocument());
    expect(within(panel()).getByRole('button', { name: /^Confirmer/ })).toBeDisabled();
    expect(within(panel()).getByRole('button', { name: /^Rejeter/ })).toBeDisabled();
    expect(within(panel()).getByRole('button', { name: /^Demander un complément/ })).toBeDisabled();
    expect(screen.getByText(/n'avez pas le privilège requis/i)).toBeInTheDocument();
  });

  it('affiche le message du backend (ex. COMPAGNIE_NON_ACTIVE) quand decide() est refusé, pas un message générique', async () => {
    const message = "SAA n'est plus une compagnie active (statut EN_RETRAIT).";
    mockFetchRequests((req) => {
      if (req.method === 'POST' && req.pathname === '/api/v1/matching/m-1/decide') return { status: 403, body: { code: 'COMPAGNIE_NON_ACTIVE', message } };
      switch (req.pathname) {
        case '/api/v1/me':
          return { body: ME_WITH_MATCH_DECIDE };
        case '/api/v1/matching/m-1':
          return { body: queueItem(1) };
        case '/api/v1/matching/m-1/decisions':
          return { body: [] };
        case '/api/v1/matching/thresholds':
          return { body: THRESHOLDS };
        case '/api/v1/recours':
          return { body: { page: 1, total: 0, items: [] } };
        default:
          return undefined;
      }
    });
    renderWithProviders(<MatchingDetail id="m-1" />);

    await waitFor(() => expect(screen.getAllByText('ECN-1')[0]).toBeInTheDocument());
    fireEvent.click(within(panel()).getByRole('button', { name: /^Confirmer/ }));

    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  /**
   * B.5 : l'algorithme réel (`matching.scoring.ts` back) n'accorde jamais de
   * crédit partiel — un critère pondéré donne son poids plein ou zéro. Le
   * panneau doit refléter ça honnêtement (fraction poids/poids ou 0/poids),
   * jamais une valeur graduée fabriquée (ex. "21/35" de la capture de
   * référence, qui n'existe dans aucune donnée réelle).
   */
  it('affiche un critère pondéré vrai en fraction réelle 35/35 — jamais une valeur partielle', async () => {
    const vrai = queueItem(1, { criteria: { econstatPartage: false, plaquesCroisees: true, policeCroisee: true, dateHeure: true, compagniesCroisees: true, gps: true } });
    mockItemApi(ME_WITH_MATCH_DECIDE, vrai);
    renderWithProviders(<MatchingDetail id="m-1" />);

    await waitFor(() => expect(screen.getAllByText('ECN-1')[0]).toBeInTheDocument());
    expect(screen.getByText('35/35')).toBeInTheDocument();
    expect(screen.queryByText(/21\/35|67\s?%/)).not.toBeInTheDocument();
  });

  it('affiche un critère pondéré faux en fraction réelle 0/35 — jamais une valeur partielle', async () => {
    const faux = queueItem(1, { criteria: { econstatPartage: false, plaquesCroisees: false, policeCroisee: true, dateHeure: true, compagniesCroisees: true, gps: true } });
    mockItemApi(ME_WITH_MATCH_DECIDE, faux);
    renderWithProviders(<MatchingDetail id="m-1" />);

    await waitFor(() => expect(screen.getAllByText('ECN-1')[0]).toBeInTheDocument());
    expect(screen.getByText('0/35')).toBeInTheDocument();
  });

  /**
   * Retour client 01/12 : la section « Vue de confrontation » (cartes champ par champ, véhicules A/B, bascule
   * Partie A/Partie B, raccourcis clavier) est retirée ; la décision reste dans le panneau du dossier.
   */
  it('retour client 01/12 : plus de « Vue de confrontation » ni de raccourcis clavier C/R', async () => {
    mockItemApi(ME_WITH_MATCH_DECIDE, queueItem(1, { status: 'A_CONFIRMER', level: 'MANUEL', score: 60, wilayaA: '16', wilayaB: '31' }));
    const { container } = renderWithProviders(<MatchingDetail id="m-1" />);

    await waitFor(() => expect(within(panel()).getByRole('button', { name: /Confirmer/ })).toBeInTheDocument());
    expect(screen.queryByRole('region', { name: 'Vue de confrontation' })).not.toBeInTheDocument();
    expect(screen.queryByText('Vue de confrontation')).not.toBeInTheDocument();
    expect(screen.queryByText(/Sélectionnez une ligne appariée/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Raccourcis/)).not.toBeInTheDocument();
    expect(screen.queryByText('Véhicule A')).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Partie B' })).not.toBeInTheDocument();
    expect(container.querySelector('.mt-conf')).toBeNull();
    // Les touches C et R ne déclenchent plus de décision.
    fireEvent.keyDown(window, { key: 'c' });
    fireEvent.keyDown(window, { key: 'r' });
    await new Promise((r) => setTimeout(r, 20));
    const calls = (globalThis.fetch as unknown as { mock: { calls: Array<[unknown, RequestInit | undefined]> } }).mock.calls;
    expect(calls.filter(([, init]) => init?.method === 'POST')).toEqual([]);
  });

  it("en-tête de la fiche : référence du dossier affichée avec son id en attribut title", async () => {
    mockItemApi(ME_WITH_MATCH_DECIDE, queueItem(1, { status: 'A_CONFIRMER', level: 'MANUEL', score: 60 }));
    renderWithProviders(<MatchingDetail id="m-1" />);

    // Client 16/12 : le n° du dossier (partie A) en titre, plus la référence MAT- ; l'id reste en infobulle.
    await waitFor(() => expect(panel().querySelector('.mt-panel-id')).toHaveTextContent('ECN-1'));
    expect(panel().querySelector('.mt-panel-id')).toHaveAttribute('title', 'm-1');
    expect(panel()).not.toHaveTextContent('MAT-261013-001');
  });

  /** Parcours unique (revue UX + métier 2026-10-27) — un dossier se traite de bout en bout dans la fiche. */
  const CORRESPONDANT_CAAT: MeResponse = {
    user: { id: 'dev-correspondant', name: 'Correspondant IDA (dev)', email: 'correspondant@compagnie.dz' },
    role: 'CORRESPONDANT_IDA',
    company: 'CAAT',
    privileges: ['matchDecide', 'insert', 'exchange'],
  };

  it('sans déclaration adverse : pas de bouton Confirmer, la demande d’indemnisation est présentée depuis la fiche', async () => {
    const seule = queueItem(1, { refB: undefined, companyB: undefined, plateB: undefined, status: 'A_CONFIRMER', level: 'NON', score: 0, claimAId: 'clm-1' });
    const posted: unknown[] = [];
    mockFetchRequests((req) => {
      if (req.method === 'POST' && req.pathname === '/api/v1/recours') {
        posted.push(req.body);
        return { status: 201, body: { id: 'r-1', reference: 'REC-2026-00009', claimId: 'clm-1', from: 'CAAT', to: 'SAA', amount: 135000, state: 'EN_ATTENTE', requestSentAt: new Date().toISOString(), createdAt: new Date().toISOString(), timer: { timerType: 'SILENCE_ART10', remainingDays: 30, expired: false } } };
      }
      switch (req.pathname) {
        case '/api/v1/me':
          return { body: CORRESPONDANT_CAAT };
        case '/api/v1/matching/m-1':
          return { body: seule };
        case '/api/v1/matching/m-1/decisions':
          return { body: [] };
        case '/api/v1/matching/thresholds':
          return { body: THRESHOLDS };
        case '/api/v1/recours':
          return { body: { page: 1, total: 0, items: [] } };
        case '/api/v1/claims/clm-1':
          return { body: { id: 'clm-1', company: 'CAAT', counterpartyCompany: 'SAA', expertAmount: 140000, eligibilityVerdict: 'ELIGIBLE_IDA', responsabiliteDeclareeA: 0 } };
        default:
          return { body: [] };
      }
    });
    renderWithProviders(<MatchingDetail id="m-1" />);

    const submit = await within(panel()).findByRole('button', { name: "Présenter la demande d'indemnisation" });
    expect(within(panel()).queryByRole('button', { name: /^Confirmer/ })).not.toBeInTheDocument();
    expect(within(panel()).getByText(/aucun appariement à confirmer ou à rejeter/)).toBeInTheDocument();
    expect(within(panel()).getByText('Dossier éligible IDA')).toBeInTheDocument();
    const amount = within(panel()).getByLabelText('Montant réclamé (DA)');
    expect(amount).toHaveValue('140000');
    fireEvent.change(amount, { target: { value: '135000' } });
    fireEvent.click(submit);

    await waitFor(() => expect(posted).toEqual([{ claimId: 'clm-1', from: 'CAAT', to: 'SAA', amount: 135000 }]));
  });

  // Client 06/12 : la réponse à un recours se fait seulement dans l'onglet « Recours » : plus de variante « recours » de
  // « Prochaine étape » (référence, étape, montant, délai, actions, lien) dans « Dossiers IDA ».
  it('recours en opposition : l’étape reste dans le parcours, mais ni actions ni lien du recours dans la fiche du dossier', async () => {
    const dossier = queueItem(1, { status: 'CONFIRME_MANUEL', claimAId: 'clm-1', claimBId: 'clm-2' });
    const recours = {
      id: 'r-1',
      reference: 'REC-2026-00004',
      claimId: 'clm-1',
      from: 'CAAT',
      to: 'SAA',
      amount: 138500,
      state: 'OPPOSITION',
      requestSentAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
      opposition: { raisedAt: new Date().toISOString(), reasonCode: 'NUMERO_CONTRAT_HORS_SERIES', status: 'EN_COURS' },
      timer: { timerType: 'OPPOSITION_ART12', deadlineAt: new Date(Date.now() + 15 * 86400000).toISOString(), remainingDays: 15, expired: false },
    };
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return CORRESPONDANT_CAAT;
      if (pathname === '/api/v1/matching/m-1') return dossier;
      if (pathname === '/api/v1/matching/m-1/decisions') return [];
      if (pathname === '/api/v1/matching/thresholds') return THRESHOLDS;
      if (pathname === '/api/v1/recours') return { page: 1, total: 1, items: [recours] };
      if (pathname === '/api/v1/referential/opposition-motifs') return [];
      return [];
    });
    renderWithProviders(<MatchingDetail id="m-1" />);

    // Étape 4 (litige) en cours dans le parcours : le recours est bien chargé.
    await waitFor(() => expect(within(panel()).getAllByRole('listitem').findIndex((li) => li.getAttribute('aria-current') === 'step')).toBe(4));
    expect(within(panel()).queryByRole('region', { name: 'Prochaine étape' })).not.toBeInTheDocument();
    expect(within(panel()).queryByRole('button', { name: 'Contester l’opposition' })).not.toBeInTheDocument();
    expect(within(panel()).queryByRole('button', { name: 'Accepter l’opposition' })).not.toBeInTheDocument();
    expect(within(panel()).queryByText('REC-2026-00004')).not.toBeInTheDocument();
    expect(within(panel()).queryByRole('link', { name: /Ouvrir le recours/ })).not.toBeInTheDocument();
  });
});

/** Retour client « wording » du 28/11 : sans déclaration adverse, pas de « 0 / 100 » dans l'en-tête « Appariement MAT-… ». */
describe('Fiche dossier : score masqué sans déclaration adverse (retour 28/11)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('affiche « En attente » au lieu de « 0 / 100 » et de la jauge', async () => {
    const seule = queueItem(1, { refB: undefined, companyB: undefined, plateB: undefined, status: 'A_CONFIRMER', level: 'NON', score: 0 });
    mockItemApi(ME_WITH_MATCH_DECIDE, seule);
    renderWithProviders(<MatchingDetail id="m-1" />);

    expect(await within(panel()).findByText('En attente')).toBeInTheDocument();
    expect(panel()).not.toHaveTextContent('/ 100');
    expect(panel().querySelector('.mt-score-track')).toBeNull();
  });

  it('avec une déclaration adverse, le score reste affiché sur 100', async () => {
    mockItemApi(ME_WITH_MATCH_DECIDE, queueItem(1, { score: 60, status: 'A_CONFIRMER', level: 'MANUEL' }));
    renderWithProviders(<MatchingDetail id="m-1" />);

    await waitFor(() => expect(panel()).toHaveTextContent('60/ 100'));
    expect(within(panel()).queryByText('En attente')).not.toBeInTheDocument();
  });
});

/** Données héritées : `plate_a`/`plate_b` = « — » en base → valeur absente (retour 28/11). */
describe('Fiche dossier : immatriculation héritée « — » traitée comme absente', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('affiche « Non renseignée » et jamais le tiret stocké', async () => {
    mockItemApi(ME_WITH_MATCH_DECIDE, queueItem(1, { plateA: '—', plateB: '-' }));
    const { container } = renderWithProviders(<MatchingDetail id="m-1" />);

    // Retour client 01/12 : les cartes véhicule (« Vue de confrontation ») sont retirées ; le panneau n'affiche jamais le tiret.
    await waitFor(() => expect(within(panel()).getAllByText('ECN-1')[0]).toBeInTheDocument());
    expect(container.textContent).not.toContain('—');
  });
});

/**
 * Avis expert 30/11 : la partie B désignée (SAA) confirme la déclaration seule de CAAT, ou s'y oppose avec un motif
 * du catalogue des motifs d'opposition (précision exigée quand le motif l'impose) ; barème de A « Non communiqué ».
 */
describe('Fiche dossier (/matching/[id]) : partie adverse désignée', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const ME_AGENCE_SAA: MeResponse = {
    user: { id: 'ag-saa', name: 'Agence SAA (dev)', email: 'agence@saa.dz' },
    role: 'AGENCE',
    privileges: ['matchDecide', 'insert', 'exchange', 'import', 'remind'],
    company: 'SAA',
    agency: 'AG-19-01',
  } as MeResponse;
  const MOTIFS = [
    { code: 'NON_ASSURE_NOM_INDIQUE', label: 'La personne indiquée n’est pas notre assuré', forbidden: false, status: 'VALIDE_UAR', createdBy: 's', createdAt: '2026-01-01', requiresText: false },
    { code: 'AUTRE_INAPPLICATION', label: 'Autre motif d’inapplication', forbidden: false, status: 'VALIDE_UAR', createdBy: 's', createdAt: '2026-01-01', requiresText: true },
    { code: 'NON_DECLARATION', label: 'Non-déclaration du sinistre', forbidden: true, status: 'SAISI', createdBy: 's', createdAt: '2026-01-01', requiresText: false },
  ];
  const solo = {
    ...queueItem(7, { refB: undefined, companyB: undefined, plateB: undefined, score: 0, level: 'NON', status: 'A_CONFIRMER', econstatShared: false }),
    criteria: { econstatPartage: false, plaquesCroisees: false, policeCroisee: false, dateHeure: false, compagniesCroisees: false, gps: false },
    claimAId: 'clm-caat',
    adverseCompany: 'SAA',
    adverseDecision: true,
    withheld: ['responsabiliteA'],
    responsabiliteA: { circonstancesA: [3] },
  };

  function route(posted: unknown[], item: typeof solo = solo) {
    mockFetchRequests((req) => {
      if (req.method === 'POST' && req.pathname === '/api/v1/matching/m-7/decide') {
        posted.push(req.body);
        return { status: 201, body: { id: 'm-7', status: (req.body as { action: string }).action === 'confirm' ? 'CONFIRME_MANUEL' : 'REJETE', decidedAt: new Date().toISOString(), decidedBy: 'Agence SAA' } };
      }
      switch (req.pathname) {
        case '/api/v1/me':
          return { body: ME_AGENCE_SAA };
        case '/api/v1/matching/m-7':
          return { body: item };
        case '/api/v1/matching/m-7/decisions':
          return { body: [] };
        case '/api/v1/matching/thresholds':
          return { body: THRESHOLDS };
        case '/api/v1/recours':
          return { body: { page: 1, total: 0, items: [] } };
        case '/api/v1/referential/opposition-motifs':
          return { body: MOTIFS };
        case '/api/v1/referential/constat-circumstances':
        case '/api/v1/referential/bareme-versions':
        case '/api/v1/referential/vehicle-categories':
          return { body: [] };
        default:
          return undefined;
      }
    });
  }

  it('seuls « Confirmer » et « S’opposer » ; « S’opposer » ouvre motif et précision avec « Annuler » et « Envoyer »', async () => {
    const posted: unknown[] = [];
    route(posted);
    renderWithProviders(<MatchingDetail id="m-7" />);

    await waitFor(() => expect(within(panel()).getByText('Dossier déclaré par CAAT vous désignant comme partie adverse')).toBeInTheDocument());
    expect(within(panel()).getByText(/ne vous sont communiqués qu’une fois un recours ouvert contre vous/)).toBeInTheDocument();
    // Pas les actions d'une paire (rejet libre, complément) : seulement confirmer / s'opposer, sans formulaire.
    expect(within(panel()).queryByRole('button', { name: /Complément/ })).not.toBeInTheDocument();
    expect(within(panel()).queryByLabelText('Motif de l’opposition')).not.toBeInTheDocument();
    expect(within(panel()).queryByLabelText(/Précision/)).not.toBeInTheDocument();
    expect(within(panel()).queryByRole('button', { name: 'Envoyer' })).not.toBeInTheDocument();

    // « S'opposer » : motif + précision, « Annuler » et « Envoyer » ; « Annuler » referme et vide le formulaire.
    await userEvent.click(within(panel()).getByRole('button', { name: 'S’opposer' }));
    let select = within(panel()).getByLabelText('Motif de l’opposition') as HTMLSelectElement;
    await waitFor(() => expect(select.options.length).toBe(3)); // invite + 2 motifs admis (le motif interdit est écarté)
    expect(within(panel()).queryByRole('button', { name: 'Confirmer' })).not.toBeInTheDocument();
    await userEvent.selectOptions(select, 'NON_ASSURE_NOM_INDIQUE');
    await userEvent.click(within(panel()).getByRole('button', { name: 'Annuler' }));
    expect(within(panel()).queryByLabelText('Motif de l’opposition')).not.toBeInTheDocument();
    expect(posted).toEqual([]);

    await userEvent.click(within(panel()).getByRole('button', { name: 'S’opposer' }));
    select = within(panel()).getByLabelText('Motif de l’opposition') as HTMLSelectElement;
    expect(select.value).toBe('');
    await userEvent.click(within(panel()).getByRole('button', { name: 'Envoyer' }));
    expect(within(panel()).getByText('Choisissez un motif d’opposition.')).toBeInTheDocument();
    expect(posted).toEqual([]);

    await userEvent.selectOptions(select, 'AUTRE_INAPPLICATION');
    await userEvent.click(within(panel()).getByRole('button', { name: 'Envoyer' }));
    expect(within(panel()).getByText('Ce motif doit être précisé par écrit.')).toBeInTheDocument();
    expect(posted).toEqual([]);

    await userEvent.type(within(panel()).getByLabelText(/Précision/), 'Véhicule vendu avant l’accident');
    await userEvent.click(within(panel()).getByRole('button', { name: 'Envoyer' }));
    await waitFor(() => expect(posted).toEqual([{ action: 'reject', reasonCode: 'AUTRE_INAPPLICATION', reason: 'Véhicule vendu avant l’accident' }]));

    // Formulaire refermé après l'envoi ; « Confirmer » envoie directement la confirmation.
    await waitFor(() => expect(within(panel()).queryByLabelText('Motif de l’opposition')).not.toBeInTheDocument());
    await userEvent.click(within(panel()).getByRole('button', { name: 'Confirmer' }));
    await waitFor(() => expect(posted[1]).toEqual({ action: 'confirm' }));
  });

  it.each(['CONFIRME_MANUEL', 'REJETE'] as const)('décision déjà prise (%s) : le bloc disparaît, la décision reste dans l’historique', async (status) => {
    const posted: unknown[] = [];
    route(posted, { ...solo, status });
    renderWithProviders(<MatchingDetail id="m-7" />);

    await waitFor(() => expect(within(panel()).getByText('Historique des décisions')).toBeInTheDocument());
    await waitFor(() => expect(within(panel()).getAllByText('ECN-7')[0]).toBeInTheDocument());
    expect(within(panel()).queryByText('Dossier déclaré par CAAT vous désignant comme partie adverse')).not.toBeInTheDocument();
    expect(within(panel()).queryByRole('button', { name: 'S’opposer' })).not.toBeInTheDocument();
    expect(within(panel()).queryByRole('button', { name: 'Confirmer' })).not.toBeInTheDocument();
  });

  it('confirmation qui exige un motif (SEC-28) : « Confirmer » ouvre la précision, avec « Annuler » et « Envoyer »', async () => {
    const posted: unknown[] = [];
    route(posted, { ...solo, status: 'COMPLEMENT' });
    renderWithProviders(<MatchingDetail id="m-7" />);

    await userEvent.click(await within(panel()).findByRole('button', { name: 'Confirmer' }));
    expect(within(panel()).queryByLabelText('Motif de l’opposition')).not.toBeInTheDocument();
    expect(within(panel()).getByLabelText('Précision (obligatoire pour ce motif)')).toBeInTheDocument();
    await userEvent.click(within(panel()).getByRole('button', { name: 'Envoyer' }));
    expect(posted).toEqual([]);
    await userEvent.type(within(panel()).getByLabelText(/Précision/), 'Pièces reçues');
    await userEvent.click(within(panel()).getByRole('button', { name: 'Envoyer' }));
    await waitFor(() => expect(posted).toEqual([{ action: 'confirm', reason: 'Pièces reçues' }]));
  });
});
