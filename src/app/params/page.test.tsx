import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { FetchRequest, mockFetchRequests, mockFetchRouter, renderWithProviders } from '@/test/render';
import { MeResponse, PlaceMeteringSummary, PlaceUser, PriceGrid } from '@/lib/types';
import ParamsPage from './page';
import { UserDetailModal } from './UserDetailModal';

const ME_ADMIN: MeResponse = {
  user: { id: 'dev-admin-uar', name: 'Admin UAR (dev)', email: 'admin@uar.dz' },
  role: 'ADMIN_UAR',
  privileges: ['admin', 'grid'],
};

const ME_WITHOUT_ADMIN: MeResponse = {
  user: { id: 'dev-op', name: 'Opérateur Place (dev)', email: 'operateur@finlab.dz' },
  role: 'CORRESPONDANT_IDA',
  privileges: ['exchange'],
};

/**
 * Q3, avis expert 30/11 : profils créables par la place (rôles prédéfinis, sans TRESORIER) et privilèges fixes ;
 * profils prédéfinis, client 30/11 : quatre profils (ni OPERATEUR_PLACE ni AUDITEUR_CSA).
 */
const PROFILES = {
  roles: ['ADMIN_UAR', 'CORRESPONDANT_IDA', 'AGENCE', 'MEMBRE_COMMISSION'],
  privileges: ['admin', 'bill', 'synth', 'refedit', 'accountCreate', 'decide'],
  matrix: {
    ADMIN_UAR: ['admin', 'bill', 'synth', 'refedit', 'accountCreate', 'decide'],
    CORRESPONDANT_IDA: ['synth', 'refedit', 'accountCreate'],
    AGENCE: [],
    MEMBRE_COMMISSION: ['synth', 'decide'],
  },
  grantable: [],
  derogations: false,
  manage: true,
};

const GRID: PriceGrid = {
  version: 'TARIF-2026.01',
  effectiveFrom: '2026-01-01',
  subscription: { label: 'Abonnement mensuel', monthly: 180_000 },
  metrics: [{ metric: 'claimsIngested', label: 'Dossiers ingérés', unit: 'dossier', includedQuota: 600, unitPrice: 120 }],
};

function placeSummary(overrides: Partial<PlaceMeteringSummary> = {}): PlaceMeteringSummary {
  return {
    period: '2026-09',
    gridVersion: 'TARIF-2026.01',
    adherentCount: 5,
    subscriptionTotal: 900_000,
    consumptionTotal: 117_250,
    revenueTotal: 1_017_250,
    inducerCount: 2,
    lines: [
      { metric: 'activeUsers', label: 'Utilisateurs actifs', unit: 'utilisateur', measured: 159, facturable: 34, amountHT: 51_000, revenueSharePct: 43.5 },
      { metric: 'ocrPages', label: 'Traitements OCR / IA', unit: 'page', measured: 21_220, facturable: 2_311, amountHT: 20_799, revenueSharePct: 17.7 },
    ],
    ...overrides,
  };
}

/** Retour client 30/11 : place à l'usage (chiffres de la maquette). */
const USAGE_GRID: PriceGrid = {
  version: 'TARIF-2026.03',
  effectiveFrom: '2026-11-22',
  subscription: { label: 'Abonnement mensuel', monthly: 0 },
  metrics: [
    { metric: 'apiCalls', label: 'Appels API', unit: '1 000 appels', includedQuota: 0, unitPrice: 45 },
    { metric: 'storageGB', label: 'Stockage documentaire', unit: 'Go-mois', includedQuota: 0, unitPrice: 85 },
  ],
};

const USAGE_SUMMARY: PlaceMeteringSummary = {
  period: '2026-11',
  gridVersion: 'TARIF-2026.03',
  adherentCount: 3,
  billedCount: 3,
  subscriptionTotal: 0,
  consumptionTotal: 955.93,
  revenueTotal: 955.93,
  inducerCount: 2,
  lines: [
    { metric: 'apiCalls', label: 'Appels API', unit: '1 000 appels', unitPrice: 45, measured: 21_216, facturable: 21_216, amountHT: 954.73, revenueSharePct: 99.9 },
    { metric: 'storageGB', label: 'Stockage documentaire', unit: 'Go-mois', unitPrice: 85, measured: 0.014, facturable: 0.014, amountHT: 1.2, revenueSharePct: 0.1 },
  ],
  companies: [
    { code: 'SAA', name: 'Société Nationale d’Assurance', totalHT: 443.4, lines: [{ metric: 'apiCalls', measured: 9842, amountHT: 442.89 }, { metric: 'storageGB', measured: 0.006, amountHT: 0.51 }] },
    { code: 'CAAT', name: 'Compagnie Algérienne des Assurances', totalHT: 320.16, lines: [{ metric: 'apiCalls', measured: 7105, amountHT: 319.73 }, { metric: 'storageGB', measured: 0.005, amountHT: 0.43 }] },
    { code: 'CASH', name: 'Compagnie d’Assurance des Hydrocarbures', totalHT: 192.37, lines: [{ metric: 'apiCalls', measured: 4269, amountHT: 192.11 }, { metric: 'storageGB', measured: 0.003, amountHT: 0.26 }] },
  ],
};

function placeUser(overrides: Partial<PlaceUser> = {}): PlaceUser {
  return { id: 'u-1', name: 'Nadia', email: 'nadia@caat.dz', role: 'CORRESPONDANT_IDA', companyId: 'CAAT', active: true, grant: [], revoke: [], ...overrides };
}

function mockParamsApi(
  me: MeResponse,
  users: PlaceUser[],
  onUpdate?: (id: string, body: unknown) => PlaceUser,
  options?: { summary?: PlaceMeteringSummary; grid?: PriceGrid },
) {
  mockFetchRouter((pathname) => {
    if (pathname === '/api/v1/me') return me;
    if (pathname === '/api/v1/admin/users') return { page: 1, total: users.length, items: users };
    if (pathname === '/api/v1/admin/users/profiles') return PROFILES;
    if (pathname.startsWith('/api/v1/metering/place-summary/')) return options?.summary ?? placeSummary();
    if (pathname === '/api/v1/pricing/grid') return options?.grid ?? GRID;
    const match = /^\/api\/v1\/admin\/users\/(.+)$/.exec(pathname);
    if (match && onUpdate) return onUpdate(match[1], undefined);
    return undefined;
  });
}

/**
 * Écran Paramétrage (/params, écran 14, Admin §5.1) — réservé au privilège
 * `admin` ; onglet Utilisateurs & accès (édition actif/suspendu, agence,
 * compagnie représentée — Q3, avis expert 30/11 : plus de dérogation de privilège).
 */
describe('Écran Paramétrage (/params)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("affiche un message d'accès réservé pour un rôle sans le privilège admin", async () => {
    mockParamsApi(ME_WITHOUT_ADMIN, []);
    renderWithProviders(<ParamsPage />);

    await waitFor(() => expect(screen.getByText('Accès réservé')).toBeInTheDocument());
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });

  it('SEC-38 : n’affiche ni l’accès réservé ni les onglets tant que /me n’est pas connu', async () => {
    let releaseMe: (v: unknown) => void = () => {};
    const meResponse = new Promise((resolve) => (releaseMe = resolve));
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const { pathname } = new URL(String(input));
        if (pathname === '/api/v1/me') {
          await meResponse;
          return new Response(JSON.stringify(ME_WITHOUT_ADMIN), { status: 200 });
        }
        return new Response(JSON.stringify({ page: 1, total: 0, items: [] }), { status: 200 });
      }),
    );
    renderWithProviders(<ParamsPage />);

    expect(await screen.findByText('Chargement…')).toBeInTheDocument();
    expect(screen.queryByText('Accès réservé')).not.toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    releaseMe(undefined);
    expect(await screen.findByText('Accès réservé')).toBeInTheDocument();
  });

  it('SEC-38 : un rôle compagnie disposant du privilège admin ne peut créer d’utilisateur que pour sa compagnie', async () => {
    const correspondantAdmin: MeResponse = { ...ME_ADMIN, role: 'CORRESPONDANT_IDA', company: 'CAAT' };
    const writes: FetchRequest[] = [];
    mockFetchRequests((req) => {
      if (req.method === 'POST') {
        writes.push(req);
        return { status: 201, body: placeUser({ id: 'u-new' }) };
      }
      if (req.pathname === '/api/v1/me') return { body: correspondantAdmin };
      if (req.pathname === '/api/v1/admin/users') return { body: { page: 1, total: 1, items: [placeUser()] } };
      if (req.pathname === '/api/v1/admin/users/profiles') return { body: PROFILES };
      return undefined;
    });
    renderWithProviders(<ParamsPage />);

    await userEvent.click(await screen.findByRole('button', { name: 'Nouvel utilisateur' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Nom *'), { target: { value: 'Karim' } });
    fireEvent.change(within(dialog).getByLabelText('E-mail *'), { target: { value: 'karim@caat.dz' } });
    fireEvent.change(within(dialog).getByLabelText('Nom d’utilisateur *'), { target: { value: 'karim.caat' } });
    fireEvent.change(within(dialog).getByLabelText('Mot de passe *'), { target: { value: 'Provisoire-2026' } });
    const roleSelect = within(dialog).getByRole('combobox', { name: 'Rôle' });
    await waitFor(() => expect(within(roleSelect).getByRole('option', { name: 'Compagnie' })).toBeInTheDocument());
    fireEvent.change(roleSelect, { target: { value: 'CORRESPONDANT_IDA' } });
    // Sa compagnie est imposée : aucun champ « Compagnie » à choisir, le code part tout seul.
    expect(within(dialog).queryByLabelText(/^Compagnie/)).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Créer' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].body).toMatchObject({ role: 'CORRESPONDANT_IDA', companyId: 'CAAT' });
  });

  it('liste les utilisateurs pour un ADMIN_UAR (privilège admin)', async () => {
    mockParamsApi(ME_ADMIN, [placeUser()]);
    renderWithProviders(<ParamsPage />);

    await waitFor(() => expect(screen.getByText('Nadia')).toBeInTheDocument());
    expect(screen.getByText('Actif')).toBeInTheDocument();
  });

  it('ouvre le détail d\'un utilisateur et affiche son statut actif/suspendu avec la case à cocher correspondante', async () => {
    mockParamsApi(ME_ADMIN, [placeUser({ active: false })]);
    renderWithProviders(<ParamsPage />);

    await waitFor(() => expect(screen.getByText('Nadia')).toBeInTheDocument());
    fireEvent.click(screen.getByText('Nadia').closest('tr')!);

    // Retours client 24/11 : en-tête de la maquette — nom, rôle, interrupteur « Actif » (vrai `role="switch"`).
    const dialog = await screen.findByRole('dialog', { name: 'Détail utilisateur : Nadia' });
    expect(within(dialog).getByRole('heading', { name: 'Nadia' })).toBeInTheDocument();
    // Q3, avis expert 30/11 : libellé du rôle prédéfini « Compagnie » (code CORRESPONDANT_IDA).
    expect(within(dialog.querySelector('.pa-ud-sub') as HTMLElement).getByText('Compagnie')).toBeInTheDocument();
    const statusSwitch = within(dialog).getByRole('switch', { name: 'Compte actif' });
    expect(statusSwitch).not.toBeChecked();
    expect(statusSwitch).toHaveAttribute('aria-checked', 'false');
    expect(within(dialog).getByText('Suspendu')).toBeInTheDocument();
    fireEvent.click(statusSwitch);
    expect(statusSwitch).toBeChecked();
    expect(within(dialog).getByText('Actif')).toBeInTheDocument();
  });

  it('Q3 : plus aucune case de privilège ni description du rôle ; l’enregistrement n’envoie aucune dérogation', async () => {
    const user = placeUser();
    const writes: FetchRequest[] = [];
    mockFetchRequests((req) => {
      if (req.method === 'PUT') {
        writes.push(req);
        return { body: { ...user, ...(req.body as object) } };
      }
      if (req.pathname === '/api/v1/me') return { body: ME_ADMIN };
      if (req.pathname === '/api/v1/admin/users') return { body: { page: 1, total: 1, items: [user] } };
      if (req.pathname === '/api/v1/admin/users/profiles') return { body: PROFILES };
      return undefined;
    });
    renderWithProviders(<ParamsPage />);

    fireEvent.click((await screen.findByText('Nadia')).closest('tr')!);
    const dialog = await screen.findByRole('dialog', { name: 'Détail utilisateur : Nadia' });
    expect(within(dialog).queryAllByRole('checkbox')).toHaveLength(0);
    expect(within(dialog).queryByText('Privilèges')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Réinitialiser au rôle' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('region', { name: 'Ce que permet ce rôle' })).not.toBeInTheDocument();
    // Retour client 01/12 : seuls les champs modifiés partent ; sans modification, rien n'est envoyé.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Aucune modification à enregistrer.')).toBeInTheDocument();
    expect(writes).toHaveLength(0);
  });

  it('Q3 : suspendre depuis la fenêtre de détail passe par la confirmation', async () => {
    const user = placeUser({ name: 'Souad', role: 'OPERATEUR_PLACE', companyId: undefined });
    mockParamsApi(ME_ADMIN, [user], (id) => ({ ...user, id, active: false }));
    renderWithProviders(<ParamsPage />);

    fireEvent.click((await screen.findByText('Souad')).closest('tr')!);
    const dialog = await screen.findByRole('dialog', { name: 'Détail utilisateur : Souad' });
    expect(within(dialog.querySelector('.pa-ud-sub') as HTMLElement).getByText('Opérateur de place')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('switch', { name: 'Compte actif' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));

    const confirm = await screen.findByRole('dialog', { name: 'Confirmer la restriction' });
    expect(confirm).toHaveTextContent('Êtes-vous sûr de vouloir suspendre le compte de Souad ?');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Confirmer' }));
    await waitFor(() => expect(screen.getByText('Utilisateur mis à jour.')).toBeInTheDocument());
  });

  it('affiche les 4 KPI (utilisateurs/actifs/suspendus/rôles) avec les bons comptes', async () => {
    const users = [
      placeUser({ id: 'u-1', name: 'Nadia', active: true }),
      placeUser({ id: 'u-2', name: 'Farid', active: true }),
      placeUser({ id: 'u-3', name: 'Ouarda', active: true }),
      placeUser({ id: 'u-4', name: 'Karim', active: false }),
      placeUser({ id: 'u-5', name: 'Samir', active: false }),
    ];
    mockParamsApi(ME_ADMIN, users);
    renderWithProviders(<ParamsPage />);

    await waitFor(() => expect(screen.getByText('Nadia')).toBeInTheDocument());
    // 5 utilisateurs (4 profils proposés, profils prédéfinis, client 30/11), dont 3 actifs et 2 suspendus — valeurs toutes
    // distinctes pour éviter toute ambiguïté. Lues dans la rangée de KPI : les onglets place / assurances affichent aussi leurs compteurs.
    const kpis = within(document.querySelector('.kpi-row') as HTMLElement);
    expect(kpis.getByText('5')).toBeInTheDocument();
    expect(kpis.getByText('3')).toBeInTheDocument();
    expect(kpis.getByText('2')).toBeInTheDocument();
    expect(await kpis.findByText('4')).toBeInTheDocument();
    expect(screen.getByText('utilisateurs')).toBeInTheDocument();
    expect(screen.getByText('actifs')).toBeInTheDocument();
    expect(screen.getByText('suspendus')).toBeInTheDocument();
    expect(screen.getByText('rôles')).toBeInTheDocument();
  });

  it('ouvre la fiche utilisateur depuis le bouton « Modifier » de la ligne', async () => {
    mockParamsApi(ME_ADMIN, [placeUser()]);
    renderWithProviders(<ParamsPage />);

    await waitFor(() => expect(screen.getByText('Nadia')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Modifier' }));
    await waitFor(() => expect(screen.getByText('Détail utilisateur : Nadia')).toBeInTheDocument());
  });

  it('affiche toujours l’identifiant (sans bouton œil) et le code de l’agence, sinon de la compagnie', async () => {
    mockParamsApi(ME_ADMIN, [
      placeUser({ id: 'u-1', name: 'Nadia' }),
      placeUser({ id: 'u-ag', name: 'Agent Oran', email: 'agent.oran@caat.dz', role: 'AGENCE', agencyCode: 'AG-31-01' }),
      placeUser({ id: 'u-2', name: 'Souad', email: 'souad@finlab.dz', role: 'OPERATEUR_PLACE', companyId: undefined }),
    ]);
    renderWithProviders(<ParamsPage />);

    await waitFor(() => expect(screen.getByText('Souad')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Afficher les e-mails' })).not.toBeInTheDocument();
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual(expect.arrayContaining(['Utilisateur', 'Identifiant', 'Code', 'Rôle', 'Accès']));
    expect(headers).not.toContain('Agence');
    expect(screen.getByRole('row', { name: /Souad.*souad@finlab\.dz/ })).toBeInTheDocument();
    // Code : l'agence d'un compte « Agence », la compagnie d'un compte du siège.
    expect(within(screen.getByRole('row', { name: /Agent Oran/ })).getByText('AG-31-01')).toHaveClass('pa-code');
    expect(within(screen.getByRole('row', { name: /Nadia/ })).getAllByText('CAAT')[0]).toHaveClass('pa-code');
    expect(screen.queryByText('GIE Algeria FinLab')).not.toBeInTheDocument();
  });

  it('permet de suspendre/activer un utilisateur directement depuis la ligne du tableau', async () => {
    const user = placeUser({ active: true });
    mockParamsApi(ME_ADMIN, [user], (id, _body) => ({ ...user, id, active: false }));
    renderWithProviders(<ParamsPage />);

    await waitFor(() => expect(screen.getByText('Nadia')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Suspendre' }));
    // Retours « Paramétrage » 23/11 : confirmation avant de suspendre ; « Annuler » ne change rien.
    const confirm = await screen.findByRole('dialog', { name: 'Confirmer la restriction' });
    expect(confirm).toHaveTextContent('Êtes-vous sûr de vouloir suspendre le compte de Nadia ?');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText('Statut mis à jour.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Suspendre' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Confirmer la restriction' })).getByRole('button', { name: 'Confirmer' }));

    await waitFor(() => expect(screen.getByText('Statut mis à jour.')).toBeInTheDocument());
    // Le clic sur le bouton d'action ne doit pas ouvrir la modale de détail (stopPropagation).
    expect(screen.queryByText('Détail utilisateur : Nadia')).not.toBeInTheDocument();
  });

  it('incident 23/11 : son propre compte (self) ne se suspend pas — bouton et interrupteur verrouillés, avec explication', async () => {
    mockParamsApi(ME_ADMIN, [placeUser({ self: true, name: 'Moi', role: 'OPERATEUR_PLACE', companyId: undefined }), placeUser({ id: 'u-2' })]);
    renderWithProviders(<ParamsPage />);

    await waitFor(() => expect(screen.getByText('Moi')).toBeInTheDocument());
    const mine = within(screen.getByText('Moi').closest('tr')!).getByRole('button', { name: 'Suspendre' });
    expect(mine).toBeDisabled();
    expect(mine).toHaveAttribute('title', 'Votre propre compte : sa suspension se fait par un autre administrateur.');
    expect(within(screen.getByText('Nadia').closest('tr')!).getByRole('button', { name: 'Suspendre' })).toBeEnabled();

    fireEvent.click(screen.getByText('Moi').closest('tr')!);
    await waitFor(() => expect(screen.getByText('Détail utilisateur : Moi')).toBeInTheDocument());
    const statusSwitch = screen.getByRole('switch', { name: 'Compte actif' });
    expect(statusSwitch).toBeDisabled();
    expect(statusSwitch).toHaveAttribute('title', 'Votre propre compte : sa suspension se fait par un autre administrateur.');
  });

  // Retour client 24/11 (convention IDA : confrontation par les agences) : le correspondant ne crée que des
  // comptes « Agence », toujours rattachés à une agence de SA compagnie (403/400 sinon côté API).
  it('retour 24/11 : un correspondant avec « Création de compte » ne crée que des comptes AGENCE, agence obligatoire (compagnie imposée)', async () => {
    const me: MeResponse = { user: { id: 'u-corr', name: 'Correspondant CAAT', email: 'c@caat.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['accountCreate', 'refedit', 'synth'], company: 'CAAT' };
    const writes: Array<{ path: string; body: unknown }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
        if (init?.method === 'POST') {
          writes.push({ path: url.pathname, body: JSON.parse(String(init.body)) });
          return json({ ...placeUser({ id: 'u-new', name: 'Agent Sétif' }) }, 201);
        }
        if (url.pathname === '/api/v1/me') return json(me);
        if (url.pathname === '/api/v1/admin/users') {
          return json({ page: 1, total: 2, items: [placeUser(), placeUser({ id: 'u-ag', name: 'Agent Oran', role: 'AGENCE', agencyCode: 'AG-31-01' })] });
        }
        if (url.pathname === '/api/v1/referential/companies') return json({ page: 1, total: 1, items: [{ id: 'co-caat', code: 'CAAT', name: 'CAAT', status: 'ACTIF' }] });
        if (url.pathname === '/api/v1/referential/agencies') {
          return json({ page: 1, total: 1, items: [{ id: 'ag-1', companyId: 'co-caat', code: 'AG-31-01', name: 'CAAT Oran Centre', type: 'AG', status: 'ACTIF' }] });
        }
        if (url.pathname.startsWith('/api/v1/referential/companies/')) return json({ page: 1, total: 0, items: [] });
        return json({ code: 'FORBIDDEN', message: 'Accès refusé.' }, 403);
      }),
    );
    renderWithProviders(<ParamsPage />);

    await waitFor(() => expect(screen.getByText('Nadia')).toBeInTheDocument());
    // Retour client 30/11 : écran « Utilisateurs », sans onglets ni note ; ni colonne « Compagnie » (forcément la sienne).
    expect(screen.getByRole('heading', { level: 1, name: 'Utilisateurs' })).toBeInTheDocument();
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.queryByText(/Comptes de votre compagnie et de ses agences/)).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Compagnie' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Suspendre' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument();
    // Colonne « Code » : l'agence d'un compte « Agence », la compagnie d'un compte du siège (plus de colonne « Agence »).
    expect(screen.getByRole('columnheader', { name: 'Code' })).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Agence' })).not.toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Agent Oran.*AG-31-01/ })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Nadia.*CAAT/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Nouvel utilisateur/ }));
    const dialog = await screen.findByRole('dialog');
    const roleSelect = within(dialog).getByRole('combobox', { name: 'Rôle' }) as HTMLSelectElement;
    // Rôle imposé : AGENCE seulement.
    expect(within(roleSelect).getAllByRole('option').map((o) => o.getAttribute('value'))).toEqual(['AGENCE']);
    expect(roleSelect).toBeDisabled();
    expect(roleSelect.value).toBe('AGENCE');
    fireEvent.change(within(dialog).getByLabelText('Nom *'), { target: { value: 'Agent Sétif' } });
    fireEvent.change(within(dialog).getByLabelText('E-mail *'), { target: { value: 'agent.setif@caat.dz' } });
    fireEvent.change(within(dialog).getByLabelText('Nom d’utilisateur *'), { target: { value: 'agent.setif' } });
    fireEvent.change(within(dialog).getByLabelText('Mot de passe *'), { target: { value: 'Provisoire-2026' } });

    // Agence obligatoire : pas d'option « Aucune — compte Compagnie » ; sans agence, l'erreur s'affiche sous le champ.
    const agencyButton = await within(dialog).findByLabelText('Agence de rattachement *');
    await waitFor(() => expect(agencyButton).toBeEnabled());
    fireEvent.click(within(dialog).getByRole('button', { name: 'Créer' }));
    await waitFor(() => expect(agencyButton).toHaveAttribute('aria-invalid', 'true'));
    expect(writes).toHaveLength(0);

    // Retour client 26/11 : agence cherchable — liste des agences de la compagnie seulement.
    await userEvent.click(agencyButton);
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getAllByRole('option').map((o) => o.textContent)).toEqual(['AG-31-01 · CAAT Oran Centre']);
    expect(screen.queryByRole('option', { name: /Aucune/ })).not.toBeInTheDocument();
    fireEvent.mouseDown(within(listbox).getByRole('option', { name: 'AG-31-01 · CAAT Oran Centre' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Créer' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({ path: '/api/v1/admin/users', body: { role: 'AGENCE', companyId: 'CAAT', agencyCode: 'AG-31-01', email: 'agent.setif@caat.dz', login: 'agent.setif' } });
  });

  // Retour client 30/11 puis avis expert (étape 0) : le correspondant crée tout profil de sa compagnie et restreint
  // ses comptes ; il ne règle plus aucun privilège (ni bouton « Modifier », ni fenêtre de privilèges).
  it('retour 30/11 : le correspondant choisit le profil à créer et restreint ses comptes, sans réglage de privilèges', async () => {
    const me: MeResponse = { user: { id: 'u-corr', name: 'Correspondant CAAT', email: 'c@caat.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['accountCreate', 'refedit', 'synth'], company: 'CAAT' };
    const agent = placeUser({ id: 'u-ag', name: 'Agent Oran', email: 'agent.oran@caat.dz', role: 'AGENCE', agencyCode: 'AG-31-01' });
    const writes: FetchRequest[] = [];
    mockFetchRequests((req) => {
      if (req.method === 'PUT') {
        writes.push(req);
        return { body: { ...agent, ...(req.body as object) } };
      }
      if (req.pathname === '/api/v1/me') return { body: me };
      if (req.pathname === '/api/v1/admin/users/profiles') {
        return {
          body: {
            // Q3, avis expert 30/11 : « Compagnie » et « Agence » ; TRESORIER n'est plus proposé.
            roles: ['CORRESPONDANT_IDA', 'AGENCE'],
            privileges: ['matchDecide', 'exchange', 'insert', 'import', 'remind', 'synth', 'pay', 'bill', 'refedit', 'accountCreate'],
            matrix: { CORRESPONDANT_IDA: ['accountCreate', 'refedit', 'synth'], AGENCE: ['matchDecide', 'exchange', 'insert', 'import', 'remind'] },
            grantable: [],
            derogations: false,
            manage: true,
          },
        };
      }
      if (req.pathname === '/api/v1/admin/users') return { body: { page: 1, total: 2, items: [agent, placeUser({ id: 'u-corr2', name: 'Autre correspondant' })] } };
      if (req.pathname === '/api/v1/referential/agencies') {
        return { body: { page: 1, total: 1, items: [{ id: 'ag-1', companyId: 'co-caat', code: 'AG-31-01', name: 'CAAT Oran Centre', type: 'AG', status: 'ACTIF' }] } };
      }
      return { status: 403, body: { code: 'FORBIDDEN', message: 'Accès refusé.' } };
    });
    renderWithProviders(<ParamsPage />);

    await waitFor(() => expect(screen.getByText('Agent Oran')).toBeInTheDocument());

    // Création : les deux profils de compagnie sont proposés (Q3 : plus de trésorier), avec leurs libellés prédéfinis.
    fireEvent.click(screen.getByRole('button', { name: /Nouvel utilisateur/ }));
    const createDialog = await screen.findByRole('dialog');
    const roleSelect = within(createDialog).getByRole('combobox', { name: 'Rôle' }) as HTMLSelectElement;
    expect(within(roleSelect).getAllByRole('option').map((o) => o.getAttribute('value'))).toEqual(['CORRESPONDANT_IDA', 'AGENCE']);
    expect(within(roleSelect).getAllByRole('option').map((o) => o.textContent)).toEqual(['Compagnie', 'Agence']);
    expect(roleSelect).toBeEnabled();
    fireEvent.click(within(createDialog).getByRole('button', { name: /Fermer/ }));

    // Étape 0 : aucun réglage de privilèges ; retour client 01/12 : « Modifier » sur le compte d'agence (et lui seul) ;
    // « Suspendre » sur le compte d'agence ; l'autre correspondant relève de la place.
    expect(screen.getAllByRole('button', { name: 'Modifier' })).toHaveLength(1);
    expect(within(screen.getByRole('row', { name: /Agent Oran/ })).getByRole('button', { name: 'Modifier' })).toBeEnabled();
    expect(screen.getByRole('row', { name: /Autre correspondant.*Géré par la place/ })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('row', { name: /Agent Oran/ })).getByRole('button', { name: 'Suspendre' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmer' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].body).toMatchObject({ active: false });
  });

  it('retour 24/11 : l’administrateur de la place qui crée un compte AGENCE choisit la compagnie puis l’agence (obligatoire)', async () => {
    const writes: FetchRequest[] = [];
    mockFetchRequests((req) => {
      if (req.method === 'POST') {
        writes.push(req);
        return { status: 201, body: placeUser({ id: 'u-new', role: 'AGENCE', agencyCode: 'AG-19-01', companyId: 'SAA' }) };
      }
      if (req.pathname === '/api/v1/me') return { body: ME_ADMIN };
      if (req.pathname === '/api/v1/admin/users') return { body: { page: 1, total: 0, items: [] } };
      if (req.pathname === '/api/v1/admin/users/profiles') return { body: PROFILES };
      if (req.pathname === '/api/v1/referential/companies') return { body: { page: 1, total: 1, items: [{ id: 'co-saa', code: 'SAA', name: 'SAA', status: 'ACTIF' }] } };
      if (req.pathname === '/api/v1/referential/agencies') {
        return { body: { page: 1, total: 1, items: [{ id: 'ag-2', companyId: 'co-saa', code: 'AG-19-01', name: 'SAA Sétif', type: 'AG', status: 'ACTIF' }] } };
      }
      return undefined;
    });
    renderWithProviders(<ParamsPage />);

    fireEvent.click(await screen.findByRole('button', { name: /Nouvel utilisateur/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Nom *'), { target: { value: 'Agent Sétif' } });
    fireEvent.change(within(dialog).getByLabelText('E-mail *'), { target: { value: 'agent.setif@saa.dz' } });
    fireEvent.change(within(dialog).getByLabelText('Nom d’utilisateur *'), { target: { value: 'agent.setif' } });
    fireEvent.change(within(dialog).getByLabelText('Mot de passe *'), { target: { value: 'Provisoire-2026' } });
    const roleSelect = await within(dialog).findByRole('combobox', { name: 'Rôle' });
    await waitFor(() => expect(within(roleSelect).getByRole('option', { name: 'Agence' })).toBeInTheDocument());
    fireEvent.change(roleSelect, { target: { value: 'AGENCE' } });
    // Compagnie : liste avec logo, puis agence de cette compagnie (même présentation que la fenêtre agence).
    const companyButton = await within(dialog).findByLabelText('Compagnie *');
    await waitFor(() => expect(companyButton).toBeEnabled());
    await userEvent.click(companyButton);
    fireEvent.mouseDown(within(await screen.findByRole('listbox')).getByRole('option', { name: /SAA/ }));
    const agencyButton = await within(dialog).findByLabelText('Agence de rattachement *');
    await waitFor(() => expect(agencyButton).toBeEnabled());
    await userEvent.click(agencyButton);
    fireEvent.mouseDown(within(await screen.findByRole('listbox')).getByRole('option', { name: 'AG-19-01 · SAA Sétif' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Créer' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].body).toMatchObject({ role: 'AGENCE', companyId: 'SAA', agencyCode: 'AG-19-01' });
  });

  it('profils prédéfinis, client 30/11 : plus d’onglet « Rôles & privilèges » ; le choix du rôle propose exactement Admin FinLab, Compagnie, Agence, Commission UAR', async () => {
    mockParamsApi(ME_ADMIN, []);
    renderWithProviders(<ParamsPage />);

    expect((await screen.findAllByRole('tab')).map((t) => t.textContent)).toEqual(expect.arrayContaining(['Utilisateurs & accès', 'Coûts & tarification']));
    expect(screen.queryByRole('tab', { name: 'Rôles & privilèges' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Nouvel utilisateur/ }));
    const roleSelect = await within(await screen.findByRole('dialog')).findByRole('combobox', { name: 'Rôle' });
    await waitFor(() => expect(within(roleSelect).getAllByRole('option')).toHaveLength(5));
    expect(within(roleSelect).getAllByRole('option').map((o) => o.textContent)).toEqual(['Choisir…', 'Admin FinLab', 'Compagnie', 'Agence', 'Commission UAR']);
  });

  it('profils prédéfinis, client 30/11 : un compte « Commission UAR » se crée sans compagnie représentée (membre de l’UAR)', async () => {
    const writes: FetchRequest[] = [];
    mockFetchRequests((req) => {
      if (req.method === 'POST') {
        writes.push(req);
        return { status: 201, body: placeUser({ id: 'u-mc', role: 'MEMBRE_COMMISSION', companyId: undefined }) };
      }
      if (req.pathname === '/api/v1/me') return { body: ME_ADMIN };
      if (req.pathname === '/api/v1/admin/users') return { body: { page: 1, total: 0, items: [] } };
      if (req.pathname === '/api/v1/admin/users/profiles') return { body: PROFILES };
      if (req.pathname === '/api/v1/referential/companies') return { body: { page: 1, total: 1, items: [{ id: 'co-saa', code: 'SAA', name: 'SAA', status: 'ACTIF' }] } };
      return undefined;
    });
    renderWithProviders(<ParamsPage />);

    fireEvent.click(await screen.findByRole('button', { name: /Nouvel utilisateur/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Nom *'), { target: { value: 'Membre UAR' } });
    fireEvent.change(within(dialog).getByLabelText('E-mail *'), { target: { value: 'membre@uar.dz' } });
    fireEvent.change(within(dialog).getByLabelText('Nom d’utilisateur *'), { target: { value: 'membre.uar' } });
    fireEvent.change(within(dialog).getByLabelText('Mot de passe *'), { target: { value: 'Provisoire-2026' } });
    const roleSelect = await within(dialog).findByRole('combobox', { name: 'Rôle' });
    await waitFor(() => expect(within(roleSelect).getByRole('option', { name: 'Commission UAR' })).toBeInTheDocument());
    fireEvent.change(roleSelect, { target: { value: 'MEMBRE_COMMISSION' } });
    // Plus de champ « compagnie représentée » à la création : le compte se crée directement.
    expect(within(dialog).queryByRole('combobox', { name: /Compagnie/ })).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Sert au déport/)).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Créer' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].body).toMatchObject({ role: 'MEMBRE_COMMISSION' });
    expect((writes[0].body as Record<string, unknown>).representedCompany).toBeUndefined();
    expect((writes[0].body as Record<string, unknown>).companyId).toBeUndefined();
  });

  it('Q3 : la Supervision (AUDITEUR_CSA) consulte la liste des comptes en lecture seule, sans création, modification, suspension ni export', async () => {
    const auditor: MeResponse = { user: { id: 'dev-auditeur', name: 'Auditeur CSA (dev)', email: 'auditeur@csa.dz' }, role: 'AUDITEUR_CSA', privileges: [] };
    const requested: string[] = [];
    mockFetchRequests((req) => {
      requested.push(req.pathname);
      if (req.pathname === '/api/v1/me') return { body: auditor };
      if (req.pathname === '/api/v1/admin/users') return { body: { page: 1, total: 1, items: [placeUser()] } };
      return { status: 403, body: { code: 'FORBIDDEN', message: 'Accès refusé.' } };
    });
    renderWithProviders(<ParamsPage />);

    expect(await screen.findByText('Nadia')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Utilisateurs' })).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent(/lecture seule/);
    expect(screen.queryAllByRole('tab', { name: /Coûts|Rôles/ })).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /Nouvel utilisateur/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Suspendre' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Nadia').closest('tr')!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(requested).not.toContain('/api/v1/admin/users/profiles');
  });

  // Retour client 30/11 : facturation à l'usage (maquette) — coûts du mois, facturation par compagnie, grille sans quota.
  it('Coûts & tarification : indicateurs, détail par inducteur et par compagnie, au centime', async () => {
    mockParamsApi(ME_ADMIN, [], undefined, { summary: USAGE_SUMMARY, grid: USAGE_GRID });
    renderWithProviders(<ParamsPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Coûts & tarification' }));

    const usage = await screen.findByRole('region', { name: "Coûts d'utilisation" });
    expect((await within(usage).findAllByText(/^955,93\sDA$/)).length).toBeGreaterThanOrEqual(2);
    expect(within(usage).getByText('À facturer ce mois')).toBeInTheDocument();
    expect(within(usage).getByText('Compagnies facturées')).toBeInTheDocument();
    expect(within(usage).getByText('Stockage (Go-mois)')).toBeInTheDocument();
    expect(within(usage).getAllByText('0,014')).toHaveLength(2); // indicateur et ligne du tableau
    expect(within(usage).getByRole('row', { name: /Appels API.*1 000 appels.*21.216.*45.*954,73/ })).toBeInTheDocument();
    // Plus d'abonnement, de quota ni de « hors forfait ».
    expect(within(usage).queryByText(/abonnement|hors forfait|Quota/i)).not.toBeInTheDocument();

    const byCompany = screen.getByRole('region', { name: 'Facturation par compagnie' });
    // Mois affiché = mois courant (horloge réelle) : seul le décompte des adhérents est vérifié.
    expect(within(byCompany).getByText(/^3 adhérents · \S+ \d{4}$/)).toBeInTheDocument();
    expect(within(byCompany).getByRole('row', { name: /Société Nationale d’Assurance.*9.842.*442,89.*443,40/ })).toBeInTheDocument();
    expect(within(byCompany).getByRole('row', { name: /^Total/ })).toHaveTextContent('955,93');
  });

  it('Coûts & tarification : navigation par mois (précédent, suivant borné au mois courant)', async () => {
    const periods: string[] = [];
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_ADMIN;
      if (pathname === '/api/v1/admin/users') return { page: 1, total: 0, items: [] };
      if (pathname === '/api/v1/admin/users/profiles') return PROFILES;
      if (pathname.startsWith('/api/v1/metering/place-summary/')) {
        const p = pathname.split('/').pop()!;
        periods.push(p);
        return { ...USAGE_SUMMARY, period: p };
      }
      if (pathname === '/api/v1/pricing/grid') return USAGE_GRID;
      return undefined;
    });
    renderWithProviders(<ParamsPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Coûts & tarification' }));
    const next = await screen.findByRole('button', { name: 'Mois suivant' });
    expect(next).toBeDisabled();
    await waitFor(() => expect(periods).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Mois précédent' }));
    await waitFor(() => expect(periods).toHaveLength(2));
    expect(periods[1] < periods[0]).toBe(true);
    expect(screen.getByRole('button', { name: 'Mois suivant' })).toBeEnabled();

    // Retour client 30/11 : clic sur le mois → sélecteur mois / année ; mois futurs grisés, Échap ferme.
    const trigger = screen.getByRole('button', { name: /Choisir le mois et l’année|\d{4}/ });
    fireEvent.click(trigger);
    const picker = await screen.findByRole('dialog', { name: 'Choisir le mois et l’année' });
    const year = Number(periods[0].slice(0, 4));
    fireEvent.click(within(picker).getByRole('button', { name: 'Année précédente' }));
    expect(within(picker).getByText(String(year - 1))).toBeInTheDocument();
    fireEvent.click(within(picker).getAllByRole('button').find((b) => /^Mars|^mars/.test(b.textContent ?? ''))!);
    await waitFor(() => expect(periods[periods.length - 1]).toBe(`${year - 1}-03`));
    expect(screen.queryByRole('dialog', { name: 'Choisir le mois et l’année' })).not.toBeInTheDocument();
    fireEvent.click(trigger);
    const again = await screen.findByRole('dialog', { name: 'Choisir le mois et l’année' });
    fireEvent.click(within(again).getByRole('button', { name: 'Année suivante' }));
    const months = within(again).getAllByRole('button').filter((b) => b.classList.contains('pb-mp-month'));
    expect(months.filter((b) => (b as HTMLButtonElement).disabled).length).toBe(12 - Number(periods[0].slice(5, 7)));
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Choisir le mois et l’année' })).not.toBeInTheDocument());
  });

  it('dashboard des coûts refusé par le serveur : la raison est affichée, sans « Réessayer » inutile (feedback 7)', async () => {
    mockParamsApi(ME_ADMIN, []);
    const routed = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/api/v1/metering/place-summary/')) {
        return new Response(JSON.stringify({ code: 'REFUS_TEST', message: 'Tableau indisponible pour cette période.' }), { status: 409, headers: { 'Content-Type': 'application/json' } });
      }
      return routed(input, init);
    });
    renderWithProviders(<ParamsPage />);

    fireEvent.click(await screen.findByRole('tab', { name: 'Coûts & tarification' }));
    expect(await screen.findByText('Tableau indisponible pour cette période.')).toBeInTheDocument();
    expect(screen.queryByText('Une erreur est survenue.')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Réessayer' })).not.toBeInTheDocument();
  });

  it('grille à l’usage (SEC-37) : prix unitaires seuls ; « Publier » crée la version suivante datée du jour, sans abonnement ni quota', async () => {
    const writes: FetchRequest[] = [];
    mockFetchRequests((req) => {
      if (req.method === 'PUT') {
        writes.push(req);
        return { body: { ...(req.body as object) } };
      }
      if (req.pathname === '/api/v1/me') return { body: ME_ADMIN };
      if (req.pathname === '/api/v1/admin/users') return { body: { page: 1, total: 0, items: [] } };
      if (req.pathname === '/api/v1/admin/users/profiles') return { body: PROFILES };
      if (req.pathname.startsWith('/api/v1/metering/place-summary/')) return { body: USAGE_SUMMARY };
      if (req.pathname === '/api/v1/pricing/grid') return { body: USAGE_GRID };
      return undefined;
    });
    renderWithProviders(<ParamsPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Coûts & tarification' }));

    const grid = await screen.findByRole('region', { name: 'Grille tarifaire' });
    expect(within(grid).getByText(/sans abonnement ni quota/)).toBeInTheDocument();
    expect(within(grid).queryByText(/Quota|Abonnement/)).not.toBeInTheDocument();
    const publish = within(grid).getByRole('button', { name: 'Publier la nouvelle grille' });
    const cancel = within(grid).getByRole('button', { name: 'Annuler' });
    expect(publish).toBeDisabled();

    const api = within(grid).getByLabelText('Appels API : Prix unitaire (DA)');
    fireEvent.change(api, { target: { value: '-1' } });
    expect(publish).toBeDisabled();
    expect(within(grid).getByRole('alert')).toHaveTextContent('positif ou nul');
    fireEvent.click(cancel);
    expect(api).toHaveValue('45');

    fireEvent.change(api, { target: { value: '50' } });
    fireEvent.click(publish);
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].pathname).toBe('/api/v1/pricing/grid');
    expect(writes[0].body).toMatchObject({
      version: 'TARIF-' + new Date().getUTCFullYear() + (new Date().getUTCFullYear() === 2026 ? '.04' : '.01'),
      effectiveFrom: new Date().toISOString().slice(0, 10),
      subscription: { monthly: 0 },
      metrics: [
        { metric: 'apiCalls', unitPrice: 50, includedQuota: 0 },
        { metric: 'storageGB', unitPrice: 85, includedQuota: 0 },
      ],
    });
  });
});

/**
 * Retours client 24/11 — fenêtre « Détail utilisateur » (maquette) : privilèges groupés par domaine
 * (compteur coché / disponible), pastille d'écart au rôle et décompte au pied, « Réinitialiser au rôle »,
 * « Afficher les non disponibles », copie de l'identifiant, « Annuler » sans enregistrement.
 */
describe('Paramétrage — fenêtre « Détail utilisateur » (maquette 24/11, Q3 : rôles prédéfinis)', () => {
  const NADIA = placeUser();

  function mockDetailApi(user: PlaceUser = NADIA) {
    const writes: FetchRequest[] = [];
    mockFetchRequests((req) => {
      if (req.method !== 'GET') {
        writes.push(req);
        return { body: { ...user, ...(req.body as object) } };
      }
      if (req.pathname === '/api/v1/me') return { body: ME_ADMIN };
      if (req.pathname === '/api/v1/admin/users') return { body: { page: 1, total: 1, items: [user] } };
      if (req.pathname === '/api/v1/admin/users/profiles') return { body: PROFILES };
      if (req.pathname === '/api/v1/referential/companies') {
        return { body: { page: 1, total: 2, items: [{ id: 'co-saa', code: 'SAA', name: 'SAA', status: 'ACTIF' }, { id: 'co-caat', code: 'CAAT', name: 'CAAT', status: 'ACTIF' }] } };
      }
      return undefined;
    });
    return writes;
  }

  async function openDetail(name = 'Nadia') {
    fireEvent.click((await screen.findByText(name)).closest('tr')!);
    return screen.findByRole('dialog', { name: `Détail utilisateur : ${name}` });
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('n’affiche plus l’identifiant ni son bouton de copie (il reste dans la colonne « Identifiant » du tableau)', async () => {
    mockDetailApi();
    renderWithProviders(<ParamsPage />);
    const dialog = await openDetail();

    expect(within(dialog).queryByText('Identifiant')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Copier l’identifiant' })).not.toBeInTheDocument();
    expect(within(dialog).getByLabelText(/^Nom/)).toBeInTheDocument();
  });

  it('« Annuler » (et Échap, et « Fermer ») ferment sans rien enregistrer : la réouverture repart du compte', async () => {
    const writes = mockDetailApi();
    renderWithProviders(<ParamsPage />);
    let dialog = await openDetail();

    fireEvent.click(within(dialog).getByRole('switch', { name: 'Compte actif' }));
    expect(within(dialog).getByRole('switch', { name: 'Compte actif' })).not.toBeChecked();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    dialog = await openDetail();
    expect(within(dialog).getByRole('switch', { name: 'Compte actif' })).toBeChecked();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    // Le bouton rond de l'en-tête (le titre standard du `Modal` est masqué en CSS, absent du rendu réel).
    dialog = await openDetail();
    fireEvent.click(within(dialog.querySelector('.pa-ud-head') as HTMLElement).getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(writes).toHaveLength(0);
  });

  it('agence de rattachement : liste étiquetée pour un compte de compagnie, envoyée seulement si elle change', async () => {
    const writes = mockDetailApi(placeUser({ agencyCode: 'ALG-01' }));
    renderWithProviders(<ParamsPage />);
    const dialog = await openDetail();

    // Retour client 26/11 : champ cherchable — l'agence actuelle est affichée, « Aucune » se choisit dans la liste.
    const agency = within(dialog).getByRole('combobox', { name: 'Agence de rattachement' }) as HTMLInputElement;
    await waitFor(() => expect(agency.value).toMatch(/^ALG-01/));
    await userEvent.clear(agency);
    await userEvent.type(agency, 'aucune');
    await userEvent.click(await screen.findByRole('option', { name: /Aucune/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].body).toEqual({ agencyCode: '' });
  });

  it('Q3b : compte « Commission » — compagnie représentée modifiable par la place, envoyée seulement si elle change', async () => {
    const member = placeUser({ id: 'u-mc', name: 'Karim', role: 'MEMBRE_COMMISSION', companyId: undefined, representedCompany: 'SAA' });
    const writes = mockDetailApi(member);
    renderWithProviders(<ParamsPage />);
    const dialog = await openDetail('Karim');

    expect(within(dialog.querySelector('.pa-ud-sub') as HTMLElement).getByText('Commission UAR')).toBeInTheDocument();
    const represented = within(dialog).getByRole('combobox', { name: 'Compagnie d’origine (déport)' }) as HTMLSelectElement;
    await waitFor(() => expect(within(represented).getByRole('option', { name: 'CAAT' })).toBeInTheDocument());
    expect(represented.value).toBe('SAA');
    fireEvent.change(represented, { target: { value: 'UAR' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].body).toEqual({ representedCompany: 'UAR' });
  });

  it('profils prédéfinis, client 30/11 : compte « Commission UAR » sans compagnie d’origine — UAR par défaut, rien envoyé tant qu’on n’en choisit pas une', async () => {
    const legacy = placeUser({ id: 'u-old', name: 'Ancien', role: 'MEMBRE_COMMISSION', companyId: undefined });
    const writes = mockDetailApi(legacy);
    renderWithProviders(<ParamsPage />);
    const dialog = await openDetail('Ancien');

    const represented = within(dialog).getByRole('combobox', { name: 'Compagnie d’origine (déport)' }) as HTMLSelectElement;
    expect(represented.value).toBe('UAR');
    expect(within(represented).getAllByRole('option')[0]).toHaveTextContent('UAR (aucune compagnie)');
    await waitFor(() => expect(within(represented).getByRole('option', { name: 'CAAT' })).toBeInTheDocument());
    fireEvent.change(represented, { target: { value: 'CAAT' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].body).toEqual({ representedCompany: 'CAAT' });
  });
});

/**
 * Retour client 01/12 — « Modifier » ouvre un formulaire de modification (place et correspondant) : Nom, E-mail, Mot de
 * passe provisoire, Rôle, « Actif », agence. Les coordonnées d'une agence (wilaya, téléphone, adresse) ne se modifient
 * que depuis la fiche de l'agence. Seuls les champs modifiés partent.
 */
describe('Paramétrage — « Modifier » : formulaire de modification (retour client 01/12)', () => {
  const AGENCY = { id: 'ag-1', companyId: 'co-caat', code: 'AG-31-01', name: 'CAAT Oran Centre', type: 'AG', status: 'ACTIF', wilayaCode: '31', phone: '041 00 00 00', address: '1 rue Larbi Ben M’hidi' };
  const AGENT = placeUser({ id: 'u-ag', name: 'Agent Oran', email: 'agent.oran@caat.dz', role: 'AGENCE', agencyCode: 'AG-31-01', loginLinked: true });
  const CORR_ME: MeResponse = { user: { id: 'u-corr', name: 'Correspondant CAAT', email: 'c@caat.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['accountCreate', 'refedit', 'synth'], company: 'CAAT' };
  const MANAGER_PROFILES = {
    roles: ['CORRESPONDANT_IDA', 'AGENCE'],
    privileges: ['accountCreate', 'refedit', 'synth'],
    matrix: { CORRESPONDANT_IDA: ['accountCreate', 'refedit', 'synth'], AGENCE: [] },
    grantable: [],
    derogations: false,
    manage: true,
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mockEditApi(me: MeResponse, users: PlaceUser[], opts: { profiles?: unknown; failPut?: { status: number; body: unknown } } = {}) {
    const writes: FetchRequest[] = [];
    mockFetchRequests((req) => {
      if (req.method !== 'GET') {
        writes.push(req);
        if (opts.failPut) return opts.failPut;
        return { body: req.pathname.startsWith('/api/v1/referential/agencies/') ? { ...AGENCY, ...(req.body as object) } : { ...users[0], ...(req.body as object) } };
      }
      if (req.pathname === '/api/v1/me') return { body: me };
      if (req.pathname === '/api/v1/admin/users') return { body: { page: 1, total: users.length, items: users } };
      if (req.pathname === '/api/v1/admin/users/profiles') return { body: opts.profiles ?? PROFILES };
      if (req.pathname === '/api/v1/referential/companies') return { body: { page: 1, total: 1, items: [{ id: 'co-caat', code: 'CAAT', name: 'CAAT', status: 'ACTIF' }] } };
      if (req.pathname === '/api/v1/referential/agencies') return { body: { page: 1, total: 1, items: [AGENCY] } };
      if (req.pathname === '/api/v1/referential/wilayas') return { body: [{ code: '16', name: 'Alger' }, { code: '31', name: 'Oran' }] };
      return undefined;
    });
    return writes;
  }

  async function openEdit(name: string) {
    fireEvent.click(within((await screen.findByText(name)).closest('tr')!).getByRole('button', { name: 'Modifier' }));
    return screen.findByRole('dialog', { name: `Détail utilisateur : ${name}` });
  }

  it('place : compte « Agence » : nom et mot de passe ; les coordonnées de l’agence ne se modifient pas ici, seul le compte est enregistré', async () => {
    const writes = mockEditApi(ME_ADMIN, [AGENT]);
    renderWithProviders(<ParamsPage />);
    const dialog = await openEdit('Agent Oran');

    // Champs obligatoires marqués de l'astérisque rouge (« Ajouter un compte »).
    expect(dialog.querySelectorAll('.cd-req').length).toBeGreaterThanOrEqual(3);
    // Wilaya, téléphone, adresse : sur la fiche de l'agence seulement, jamais dans la fiche d'un utilisateur.
    await waitFor(() => expect(within(dialog).getByLabelText(/^Agence de rattachement/)).toBeInTheDocument());
    for (const field of ['Wilaya', 'Téléphone', 'Adresse']) expect(within(dialog).queryByLabelText(field)).not.toBeInTheDocument();

    fireEvent.change(within(dialog).getByLabelText(/^Nom/), { target: { value: 'Agent Oran Centre' } });
    fireEvent.change(within(dialog).getByLabelText(/^Mot de passe/), { target: { value: 'Provisoire-2026' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({ method: 'PUT', pathname: '/api/v1/admin/users/u-ag', body: { name: 'Agent Oran Centre', password: 'Provisoire-2026' } });
    expect(Object.keys(writes[0].body as object).sort()).toEqual(['name', 'password']);
    expect(await screen.findByText('Utilisateur mis à jour.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('validation au clic sur « Enregistrer » : aucune erreur avant, puis message et focus sur le premier champ en erreur, rien n’est envoyé', async () => {
    const writes = mockEditApi(ME_ADMIN, [AGENT]);
    renderWithProviders(<ParamsPage />);
    const dialog = await openEdit('Agent Oran');

    const name = within(dialog).getByLabelText(/^Nom/);
    fireEvent.change(name, { target: { value: ' ' } });
    fireEvent.change(within(dialog).getByLabelText(/^E-mail/), { target: { value: 'pas-un-mail' } });
    expect(within(dialog).queryByText('Saisissez le nom complet.')).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    expect(await within(dialog).findByText('Saisissez le nom complet.')).toBeInTheDocument();
    expect(within(dialog).getByText('Saisissez une adresse e-mail valide.')).toBeInTheDocument();
    expect(name).toHaveFocus();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(writes).toHaveLength(0);
  });

  it('place : changement de rôle : « Agence » exige une agence, puis rôle et agence partent ensemble', async () => {
    const nadia = placeUser({ id: 'u-1' });
    const writes = mockEditApi(ME_ADMIN, [nadia]);
    renderWithProviders(<ParamsPage />);
    const dialog = await openEdit('Nadia');

    const role = within(dialog).getByRole('combobox', { name: /^Rôle/ }) as HTMLSelectElement;
    expect(within(role).getAllByRole('option').map((o) => o.getAttribute('value'))).toEqual(['ADMIN_UAR', 'CORRESPONDANT_IDA', 'AGENCE', 'MEMBRE_COMMISSION']);
    fireEvent.change(role, { target: { value: 'AGENCE' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    expect(await within(dialog).findByText('Choisissez l’agence de rattachement.')).toBeInTheDocument();
    expect(writes).toHaveLength(0);

    const agencyBox = within(dialog).getByRole('combobox', { name: /^Agence de rattachement/ });
    await waitFor(() => expect(agencyBox).toBeEnabled());
    await userEvent.click(agencyBox);
    await userEvent.click(await screen.findByRole('option', { name: 'AG-31-01 · CAAT Oran Centre' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].body).toEqual({ role: 'AGENCE', agencyCode: 'AG-31-01' });
  });

  it('place : changement de rôle refusé par le serveur : message traduit affiché, la fenêtre reste ouverte', async () => {
    const souad = placeUser({ id: 'u-2', name: 'Souad', role: 'ADMIN_UAR', companyId: undefined });
    mockEditApi(ME_ADMIN, [souad], { failPut: { status: 400, body: { code: 'ROLE_NON_PROPOSE', message: 'Profil non proposé.' } } });
    renderWithProviders(<ParamsPage />);
    const dialog = await openEdit('Souad');

    fireEvent.change(within(dialog).getByRole('combobox', { name: /^Rôle/ }), { target: { value: 'MEMBRE_COMMISSION' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText(/Ce profil n’est plus proposé/)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Détail utilisateur : Souad' })).toBeInTheDocument();
  });

  it('place : passage d’un rôle de la place à « Compagnie » : la compagnie devient obligatoire', async () => {
    const souad = placeUser({ id: 'u-2', name: 'Souad', role: 'ADMIN_UAR', companyId: undefined });
    const writes = mockEditApi(ME_ADMIN, [souad]);
    renderWithProviders(<ParamsPage />);
    const dialog = await openEdit('Souad');

    fireEvent.change(within(dialog).getByRole('combobox', { name: /^Rôle/ }), { target: { value: 'CORRESPONDANT_IDA' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    expect(await within(dialog).findByText('Choisissez la compagnie du compte.')).toBeInTheDocument();
    const company = within(dialog).getByRole('combobox', { name: /^Compagnie/ });
    await waitFor(() => expect(within(company).getByRole('option', { name: 'CAAT' })).toBeInTheDocument());
    fireEvent.change(company, { target: { value: 'CAAT' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].body).toEqual({ role: 'CORRESPONDANT_IDA', companyId: 'CAAT' });
  });

  it('son propre compte : rôle non modifiable', async () => {
    mockEditApi(ME_ADMIN, [placeUser({ id: 'u-me', name: 'Moi', role: 'ADMIN_UAR', companyId: undefined, self: true })]);
    renderWithProviders(<ParamsPage />);
    const dialog = await openEdit('Moi');
    const role = within(dialog).getByRole('combobox', { name: /^Rôle/ });
    expect(role).toBeDisabled();
    expect(role).toHaveAttribute('title', 'Votre propre rôle se modifie par un autre administrateur.');
  });

  it('correspondant : « Modifier » sur ses comptes « Agence » (grisé sur le sien) ; rôle en lecture, agence modifiable (mutation) ; seul le compte est enregistré', async () => {
    const own = placeUser({ id: 'u-corr', name: 'Moi Correspondant', self: true });
    const writes = mockEditApi(CORR_ME, [AGENT, own], { profiles: MANAGER_PROFILES });
    renderWithProviders(<ParamsPage />);

    const mine = within((await screen.findByText('Moi Correspondant')).closest('tr')!).getByRole('button', { name: 'Modifier' });
    expect(mine).toBeDisabled();
    expect(mine).toHaveAttribute('title', 'Votre propre compte se modifie par l’administration de la place.');
    // La ligne ne s'ouvre pas au clic (seul le bouton « Modifier » ouvre la fenêtre).
    fireEvent.click(screen.getByText('Agent Oran').closest('tr')!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const dialog = await openEdit('Agent Oran');
    const role = within(dialog).getByRole('combobox', { name: /^Rôle/ });
    expect(role).toBeDisabled();
    expect(role).toHaveAttribute('title', 'Le rôle d’un compte se modifie par l’administration de la place.');
    // Avis expert 01/12 : le compte « Compagnie » mute un compte « Agence » vers une autre de ses agences ; sans
    // changement d'agence, aucun motif n'est demandé et l'agence ne part pas.
    await waitFor(() => expect(within(dialog).getByRole('combobox', { name: /^Agence de rattachement/ })).toBeEnabled());
    expect(within(dialog).queryByLabelText(/^Motif de la mutation/)).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Adresse')).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/^E-mail/), { target: { value: 'oran.centre@caat.dz' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    // Le serveur n'accepte du correspondant que nom, e-mail, mot de passe et « Actif » ; rien sur la fiche de l'agence.
    expect(writes[0]).toMatchObject({ pathname: '/api/v1/admin/users/u-ag', body: { email: 'oran.centre@caat.dz' } });
    expect(Object.keys(writes[0].body as object)).toEqual(['email']);
  });
});

/**
 * Avis expert 01/12 — mutation d'un compte « Agence » par le compte « Compagnie » (siège) : vers une autre agence ou
 * succursale de sa compagnie (jamais la DG), motif obligatoire ; `PUT /admin/users/:id` avec `agencyCode` et `motif`.
 * Refus métier traduits (409 MUTATION_AGENCE_ORPHELINE avec les dossiers en cours) ; son propre compte reste verrouillé.
 */
describe('Paramétrage — mutation d’un compte « Agence » (avis expert 01/12)', () => {
  const AGENCIES = [
    { id: 'ag-1', companyId: 'co-caat', code: 'AG-31-01', name: 'CAAT Oran Centre', type: 'AG', status: 'ACTIF', wilayaCode: '31' },
    { id: 'ag-2', companyId: 'co-caat', code: 'DR-16', name: 'CAAT Succursale Alger', type: 'DR', status: 'ACTIF', wilayaCode: '16' },
    { id: 'ag-3', companyId: 'co-caat', code: 'DG-01', name: 'CAAT Direction générale', type: 'DG', status: 'ACTIF', wilayaCode: '16' },
  ];
  const AGENT = placeUser({ id: 'u-ag', name: 'Agent Oran', email: 'agent.oran@caat.dz', role: 'AGENCE', agencyCode: 'AG-31-01', loginLinked: true });
  const HEAD: MeResponse = { user: { id: 'u-corr', name: 'Correspondant CAAT', email: 'c@caat.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['accountCreate', 'refedit', 'synth'], company: 'CAAT' };
  const MANAGER_PROFILES = {
    roles: ['CORRESPONDANT_IDA', 'AGENCE'],
    privileges: ['accountCreate', 'refedit', 'synth'],
    matrix: { CORRESPONDANT_IDA: ['accountCreate', 'refedit', 'synth'], AGENCE: [] },
    grantable: [],
    derogations: false,
    manage: true,
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mockTransferApi(users: PlaceUser[], failPut?: { status: number; body: unknown }) {
    const writes: FetchRequest[] = [];
    mockFetchRequests((req) => {
      if (req.method !== 'GET') {
        writes.push(req);
        if (failPut) return failPut;
        return { body: { ...users[0], ...(req.body as object) } };
      }
      if (req.pathname === '/api/v1/me') return { body: HEAD };
      if (req.pathname === '/api/v1/admin/users') return { body: { page: 1, total: users.length, items: users } };
      if (req.pathname === '/api/v1/admin/users/profiles') return { body: MANAGER_PROFILES };
      if (req.pathname === '/api/v1/referential/companies') return { body: { page: 1, total: 1, items: [{ id: 'co-caat', code: 'CAAT', name: 'CAAT', status: 'ACTIF' }] } };
      if (req.pathname === '/api/v1/referential/agencies') return { body: { page: 1, total: AGENCIES.length, items: AGENCIES } };
      if (req.pathname === '/api/v1/referential/wilayas') return { body: [{ code: '16', name: 'Alger' }, { code: '31', name: 'Oran' }] };
      return undefined;
    });
    return writes;
  }

  async function openEdit(name: string) {
    fireEvent.click(within((await screen.findByText(name)).closest('tr')!).getByRole('button', { name: 'Modifier' }));
    return screen.findByRole('dialog', { name: `Détail utilisateur : ${name}` });
  }

  async function pickAgency(dialog: HTMLElement, option: string) {
    const box = within(dialog).getByRole('combobox', { name: /^Agence de rattachement/ });
    await waitFor(() => expect(box).toBeEnabled());
    await userEvent.click(box);
    await userEvent.click(await screen.findByRole('option', { name: option }));
  }

  it('le siège mute un compte « Agence » : liste sans la DG, motif exigé avant d’enregistrer, agence et motif envoyés', async () => {
    const writes = mockTransferApi([AGENT]);
    renderWithProviders(<ParamsPage />);
    const dialog = await openEdit('Agent Oran');

    const box = within(dialog).getByRole('combobox', { name: /^Agence de rattachement/ });
    await waitFor(() => expect(box).toBeEnabled());
    await userEvent.click(box);
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
    expect(options).toContain('AG-31-01 · CAAT Oran Centre');
    expect(options).toContain('DR-16 · CAAT Succursale Alger');
    expect(options.some((o) => o?.includes('DG-01'))).toBe(false);
    await userEvent.click(screen.getByRole('option', { name: 'DR-16 · CAAT Succursale Alger' }));

    // Agence changée : le motif apparaît, obligatoire ; « Enregistrer » reste grisé tant qu'il est vide.
    const motif = await within(dialog).findByLabelText(/^Motif de la mutation/);
    expect(motif).toHaveAttribute('aria-required', 'true');
    const save = within(dialog).getByRole('button', { name: 'Enregistrer' });
    expect(save).toBeDisabled();
    fireEvent.change(motif, { target: { value: 'Réaffectation à la succursale d’Alger' } });
    expect(save).toBeEnabled();
    fireEvent.click(save);

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({ method: 'PUT', pathname: '/api/v1/admin/users/u-ag' });
    expect(writes[0].body).toEqual({ agencyCode: 'DR-16', motif: 'Réaffectation à la succursale d’Alger' });
    expect(await screen.findByText('Compte rattaché à l’agence DR-16 : ses sessions ouvertes ont été fermées.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('409 MUTATION_AGENCE_ORPHELINE : message traduit avec les dossiers en cours de l’agence d’origine, la fenêtre reste ouverte', async () => {
    mockTransferApi([AGENT], {
      status: 409,
      body: { code: 'MUTATION_AGENCE_ORPHELINE', message: 'Agence orpheline', details: { pending: { recours: 2, matching: 1, rectifications: 0 } } },
    });
    renderWithProviders(<ParamsPage />);
    const dialog = await openEdit('Agent Oran');
    await pickAgency(dialog, 'DR-16 · CAAT Succursale Alger');
    fireEvent.change(await within(dialog).findByLabelText(/^Motif de la mutation/), { target: { value: 'Départ' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));

    expect(await screen.findByText(/l’agence d’origine n’aurait plus aucun compte actif .*\(2 recours, 1 dossiers à confirmer, 0 rectifications\)/)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Détail utilisateur : Agent Oran' })).toBeInTheDocument();
  });

  it('son propre compte (self) : agence et « Actif » verrouillés, aucun motif', async () => {
    mockTransferApi([]);
    const own = placeUser({ id: 'u-own', name: 'Agent Moi', role: 'AGENCE', agencyCode: 'AG-31-01', self: true });
    renderWithProviders(<UserDetailModal user={own} mode="manager" roles={['AGENCE']} saving={false} onClose={() => undefined} onSave={() => undefined} />);

    const dialog = await screen.findByRole('dialog', { name: 'Détail utilisateur : Agent Moi' });
    await waitFor(() => expect(within(dialog).getByText('Votre propre agence se modifie par l’administration de la place.')).toBeInTheDocument());
    expect(within(dialog).getByRole('combobox', { name: /^Agence de rattachement/ })).toBeDisabled();
    expect(within(dialog).getByRole('switch')).toBeDisabled();
    expect(within(dialog).queryByLabelText(/^Motif de la mutation/)).not.toBeInTheDocument();
  });
});
