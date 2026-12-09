import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgencyDetail, AgencyDetailResponse } from '@/components/agences/AgencyDetail';
import { mockFetchRequests, renderWithProviders } from '@/test/render';
import { ClaimView, MeResponse, PlaceUser } from '@/lib/types';

const search = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/agences/AG-19-01',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  useSearchParams: () => search.params,
}));

const ME_CORRESPONDANT: MeResponse = {
  user: { id: 'u-corr', name: 'Correspondant SAA', email: 'c@saa.dz' },
  role: 'CORRESPONDANT_IDA',
  privileges: ['accountCreate', 'refedit', 'synth'],
  company: 'SAA',
};
const ME_AGENCE: MeResponse = {
  user: { id: 'u-ag', name: 'Agent Sétif', email: 'a@saa.dz' },
  role: 'AGENCE',
  privileges: ['matchDecide', 'exchange', 'insert', 'import', 'remind'],
  company: 'SAA',
  agency: 'AG-19-01',
};
const ME_OPERATEUR: MeResponse = { user: { id: 'u-op', name: 'Opérateur', email: 'op@finlab.dz' }, role: 'OPERATEUR_PLACE', privileges: [] };

const DETAIL: AgencyDetailResponse = {
  company: 'SAA',
  generatedAt: '2026-11-29T08:00:00.000Z',
  agency: {
    code: 'AG-19-01',
    name: 'SAA Sétif Centre',
    type: 'AG',
    wilaya: '19',
    status: 'ACTIF',
    accounts: 2,
    activeAccounts: 1,
    claims: 12,
    claimsEligible: 9,
    claimsLast30d: 4,
    matched: 7,
    recoursOpen: 2,
    recoursClosed: 5,
    amountClaimed: 1_250_000,
    lastActivityAt: '2026-11-27T13:32:00.000Z',
    createdAt: '2026-10-03T09:00:00.000Z',
  },
};

const CLAIMS: ClaimView[] = [
  { id: 'c1', numEconstat: 'REC-2026-00031', company: 'SAA', state: 'EN_RECOURS', estimatedAmount: 151_500, createdAt: '2026-11-27T10:00:00.000Z' },
  { id: 'c2', numEconstat: 'DOS-2026-00412', company: 'SAA', state: 'APPARIE', createdAt: '2026-11-21T10:00:00.000Z' },
  { id: 'c3', numEconstat: 'REC-2026-00019', company: 'SAA', state: 'REGLE', estimatedAmount: 86_000, createdAt: '2026-11-12T10:00:00.000Z' },
];

const KARIM: PlaceUser = { id: '11111111-1111-4111-8111-000000000001', name: 'Karim Benali', email: 'karim.benali@saa.test', username: 'karim.benali', loginLinked: true, role: 'AGENCE', companyId: 'SAA', agencyCode: 'AG-19-01', active: true, grant: [], revoke: [] };
const NADIA: PlaceUser = { id: '11111111-1111-4111-8111-000000000002', name: 'Nadia Mekki', email: 'nadia.mekki@saa.test', role: 'AGENCE', companyId: 'SAA', agencyCode: 'AG-19-01', active: false, grant: [], revoke: [] };

type Req = { method: string; pathname: string; url: URL; body: unknown };

function route(me: MeResponse, opts: { detail?: AgencyDetailResponse | 404; onPut?: (body: unknown) => PlaceUser; onPost?: (body: unknown) => PlaceUser } = {}) {
  const requests: Req[] = [];
  mockFetchRequests((req) => {
    requests.push(req);
    const { method, pathname, body } = req;
    const ok = (b: unknown) => ({ body: b });
    if (pathname === '/api/v1/me') return ok(me);
    if (pathname === '/api/v1/referential/wilayas') return ok([{ code: '19', name: 'Sétif' }]);
    if (pathname === '/api/v1/stats/agencies/AG-19-01') {
      const d = opts.detail ?? DETAIL;
      return d === 404 ? { status: 404, body: { code: 'NOT_FOUND', message: 'Agence introuvable.' } } : ok(d);
    }
    if (pathname === '/api/v1/claims') return ok({ page: 1, total: CLAIMS.length, items: CLAIMS });
    if (pathname === '/api/v1/admin/users' && method === 'GET') return ok({ page: 1, total: 2, items: [KARIM, NADIA] });
    if (pathname === '/api/v1/admin/users' && method === 'POST' && opts.onPost) return ok(opts.onPost(body));
    if (pathname.startsWith('/api/v1/admin/users/') && method === 'PUT' && opts.onPut) return ok(opts.onPut(body));
    return undefined;
  });
  return requests;
}

beforeEach(() => {
  search.params = new URLSearchParams();
});
afterEach(() => vi.unstubAllGlobals());

/** Retour client 29/11 (vidéo prototype) — fiche agence `/agences/[code]`. */
describe('Fiche agence (/agences/[code])', () => {
  it('correspondant : fil d’Ariane, titre et statut, tuiles, dossiers récents, comptes, informations', async () => {
    const requests = route(ME_CORRESPONDANT);
    renderWithProviders(<AgencyDetail code="AG-19-01" />);

    expect(await screen.findByRole('heading', { level: 1, name: /SAA Sétif Centre/ })).toBeInTheDocument();
    const crumbs = screen.getByRole('navigation', { name: 'Fil d’Ariane' });
    expect(within(crumbs).getByRole('link', { name: 'Mes agences' })).toHaveAttribute('href', '/agences');
    expect(within(crumbs).getByText('SAA Sétif Centre')).toHaveAttribute('aria-current', 'page');
    expect(within(screen.getByRole('heading', { level: 1 })).getByText('Actif')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Wilaya 19 · Sétif')).toBeInTheDocument());

    // Compagnie imposée par le jeton : aucun paramètre `company`.
    const detailReq = requests.find((r) => r.pathname === '/api/v1/stats/agencies/AG-19-01')!;
    expect(detailReq.url.searchParams.get('company')).toBeNull();

    const kpi = (label: string) => screen.getByText(label, { selector: '.kpi-label' }).closest('.kpi') as HTMLElement;
    expect(within(kpi('Dossiers')).getByText('12')).toBeInTheDocument();
    expect(within(kpi('Éligibles IDA')).getByText('9')).toBeInTheDocument();
    expect(within(kpi('Appariés')).getByText('7')).toBeInTheDocument();
    expect(within(kpi('Recours en cours / clos')).getByText('2 / 5')).toBeInTheDocument();
    expect(kpi('Montant réclamé').textContent).toMatch(/1[\s  ]250[\s  ]000\s?DA/);

    // Dossiers récents : 5 derniers de l'agence, lien vers chaque dossier, « Tout voir » filtré sur l'agence.
    const recent = screen.getByRole('region', { name: 'Dossiers récents' });
    await waitFor(() => expect(within(recent).getByRole('link', { name: /REC-2026-00031/ })).toHaveAttribute('href', '/dossiers/c1'));
    expect(within(recent).getByText('En recours')).toBeInTheDocument();
    expect(within(recent).getByText('Apparié')).toBeInTheDocument();
    expect(within(recent).getByText('Réglé')).toBeInTheDocument();
    expect(within(recent).getByRole('link', { name: /Tout voir/ })).toHaveAttribute('href', '/dossiers?agency=AG-19-01');
    const claimsReq = requests.find((r) => r.pathname === '/api/v1/claims')!;
    expect(Object.fromEntries(claimsReq.url.searchParams)).toMatchObject({ agency: 'AG-19-01', pageSize: '5', sort: 'createdAt', order: 'desc' });

    // Comptes de l'agence : filtre `agencyCode`, compteur actifs / total, pastilles Actif / Restreint.
    const accounts = screen.getByRole('region', { name: 'Comptes' });
    await waitFor(() => expect(within(accounts).getByText('Karim Benali')).toBeInTheDocument());
    expect(within(accounts).getByText('1 / 2 actifs')).toBeInTheDocument();
    expect(within(accounts).getByText('Restreint')).toBeInTheDocument();
    expect(requests.find((r) => r.pathname === '/api/v1/admin/users')!.url.searchParams.get('agencyCode')).toBe('AG-19-01');

    // Informations (heure d'Alger) ; aucune valeur avec un tiret cadratin.
    const info = screen.getByRole('region', { name: 'Informations' });
    expect(within(info).getByText('27/11/2026 à 14:32')).toBeInTheDocument();
    expect(within(info).getByText('03/10/2026')).toBeInTheDocument();
    expect(within(info).getByText('4')).toBeInTheDocument();
    expect(info.textContent).not.toContain('—');
    expect(screen.getByRole('button', { name: /Ajouter un compte/ })).toHaveClass('btn-primary');
  });

  it('« Paramètres du compte » : seuls les champs modifiés partent (ni rôle, ni agence, ni dérogation), puis le toast', async () => {
    const puts: unknown[] = [];
    route(ME_CORRESPONDANT, {
      onPut: (body) => {
        puts.push(body);
        return { ...KARIM, ...(body as object), active: false };
      },
    });
    renderWithProviders(<AgencyDetail code="AG-19-01" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Paramètres du compte de Karim Benali' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Paramètres du compte' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Nom complet')).toHaveValue('Karim Benali');
    expect(within(dialog).getByLabelText('Nom d’utilisateur')).toHaveAttribute('readonly');
    expect(within(dialog).getByLabelText('E-mail')).toHaveValue('karim.benali@saa.test');
    const password = within(dialog).getByLabelText('Nouveau mot de passe');
    expect(password).toHaveAttribute('placeholder', 'Laisser vide pour ne pas le changer');
    expect(password).toHaveAttribute('type', 'password');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Afficher le mot de passe' }));
    expect(password).toHaveAttribute('type', 'text');

    // Mot de passe trop court : refusé à l'écran.
    fireEvent.change(password, { target: { value: 'court' } });
    fireEvent.blur(password);
    expect(within(dialog).getByText('Au moins 8 caractères.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Enregistrer' })).toBeDisabled();

    fireEvent.change(password, { target: { value: 'Provisoire-2026' } });
    fireEvent.change(within(dialog).getByLabelText('Nom complet'), { target: { value: 'Karim Benali Test' } });
    const restrict = within(dialog).getByRole('switch', { name: /Restreindre l’utilisateur/ });
    expect(restrict).not.toBeChecked();
    fireEvent.click(restrict);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));

    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toEqual({ name: 'Karim Benali Test', password: 'Provisoire-2026', active: false });
    expect(await screen.findByText('Compte de Karim Benali Test mis à jour.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('compte sans compte de connexion relié : pas de champ mot de passe ; Échap ferme la fenêtre', async () => {
    route(ME_CORRESPONDANT);
    renderWithProviders(<AgencyDetail code="AG-19-01" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Paramètres du compte de Nadia Mekki' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByLabelText('Nouveau mot de passe')).not.toBeInTheDocument();
    expect(within(dialog).getByText(/pas de compte de connexion relié/)).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Nom d’utilisateur')).not.toBeInTheDocument();
    // Compte restreint : l'interrupteur reflète l'état.
    expect(within(dialog).getByRole('switch', { name: /Restreindre/ })).toBeChecked();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('« Ajouter un compte » : compte AGENCE rattaché à CETTE agence (POST /admin/users)', async () => {
    const posted: unknown[] = [];
    route(ME_CORRESPONDANT, {
      onPost: (body) => {
        posted.push(body);
        return { ...KARIM, id: 'new', name: 'Agent Test e2e' };
      },
    });
    renderWithProviders(<AgencyDetail code="AG-19-01" />);
    fireEvent.click(await screen.findByRole('button', { name: /Ajouter un compte/ }));
    const dialog = await screen.findByRole('dialog');
    // Retour client 30/11 : ni sous-titre ni aide ni erreur avant saisie ; bouton toujours cliquable ; erreurs au clic.
    expect(within(dialog).queryByText(/rattaché à SAA Sétif Centre/)).not.toBeInTheDocument();
    expect(dialog.querySelectorAll('[aria-invalid="true"], .ag-field-err')).toHaveLength(0);
    expect(within(dialog).queryByText(/Sans espace ni accent|Au moins 8 caractères/)).not.toBeInTheDocument();
    const submit = within(dialog).getByRole('button', { name: 'Créer le compte' });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() => expect(dialog.querySelectorAll('[aria-invalid="true"]')).toHaveLength(4));
    expect(within(dialog).getByText('Saisissez le nom d’utilisateur.')).toBeInTheDocument();
    expect(within(dialog).getByText('Le mot de passe doit contenir au moins 8 caractères.')).toBeInTheDocument();
    // Le premier champ à corriger reçoit le focus et est décrit par son erreur.
    expect(document.activeElement).toBe(within(dialog).getByLabelText(/^Nom complet/));
    expect(within(dialog).getByLabelText(/^Nom complet/)).toHaveAccessibleDescription('Saisissez le nom complet.');
    expect(posted).toHaveLength(0);
    // Champs obligatoires : astérisque rouge.
    expect(dialog.querySelectorAll('label .cd-req')).toHaveLength(4);
    fireEvent.change(within(dialog).getByLabelText(/^Nom complet/), { target: { value: 'Agent Test e2e' } });
    fireEvent.change(within(dialog).getByLabelText(/^Nom d’utilisateur/), { target: { value: 'agent.test' } });
    fireEvent.change(within(dialog).getByLabelText(/^E-mail/), { target: { value: 'agent.test@saa.test' } });
    fireEvent.change(within(dialog).getByLabelText(/^Mot de passe/), { target: { value: 'Provisoire-2026' } });
    await waitFor(() => expect(dialog.querySelectorAll('[aria-invalid="true"]')).toHaveLength(0));
    fireEvent.click(submit);
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({ name: 'Agent Test e2e', email: 'agent.test@saa.test', login: 'agent.test', password: 'Provisoire-2026', role: 'AGENCE', companyId: 'SAA', agencyCode: 'AG-19-01' });
    expect(await screen.findByText('Compte de Agent Test e2e créé.')).toBeInTheDocument();
  });

  it('compte AGENCE (moindre privilège) : sa fiche, sans gestion des comptes ; « Tout voir » vers ses dossiers', async () => {
    const requests = route(ME_AGENCE);
    renderWithProviders(<AgencyDetail code="AG-19-01" />);
    expect(await screen.findByRole('heading', { level: 1, name: /SAA Sétif Centre/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('link', { name: /REC-2026-00031/ })).toBeInTheDocument());
    expect(screen.queryByRole('region', { name: 'Comptes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ajouter un compte/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Tout voir/ })).toHaveAttribute('href', '/dossiers');
    expect(requests.some((r) => r.pathname === '/api/v1/admin/users')).toBe(false);
    // Le filtre `agency` n'est pas envoyé : son périmètre d'agence s'applique côté API.
    expect(requests.find((r) => r.pathname === '/api/v1/claims')!.url.searchParams.get('agency')).toBeNull();
  });

  it('agence hors périmètre ou inconnue (404) : message et retour à la liste, rien d’autre n’est chargé', async () => {
    const requests = route(ME_CORRESPONDANT, { detail: 404 });
    renderWithProviders(<AgencyDetail code="AG-19-01" />);
    expect(await screen.findByText('Cette agence est introuvable, ou ne fait pas partie de votre périmètre.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Retour à Mes agences' })).toHaveAttribute('href', '/agences');
    expect(requests.some((r) => r.pathname === '/api/v1/claims' || r.pathname === '/api/v1/admin/users')).toBe(false);
  });

  it('rôle de place : la compagnie vient de l’adresse (`?company=`) ; sans elle, renvoi vers la liste', async () => {
    search.params = new URLSearchParams({ company: 'SAA' });
    const requests = route(ME_OPERATEUR);
    renderWithProviders(<AgencyDetail code="AG-19-01" />);
    expect(await screen.findByRole('heading', { level: 1, name: /SAA Sétif Centre/ })).toBeInTheDocument();
    expect(requests.find((r) => r.pathname === '/api/v1/stats/agencies/AG-19-01')!.url.searchParams.get('company')).toBe('SAA');
    await waitFor(() => expect(screen.getByRole('link', { name: /Tout voir/ })).toHaveAttribute('href', '/dossiers?company=SAA&agency=AG-19-01'));
  });

  it('rôle de place sans compagnie : invitation à la choisir dans la liste', async () => {
    const requests = route(ME_OPERATEUR);
    renderWithProviders(<AgencyDetail code="AG-19-01" />);
    expect(await screen.findByText('Choisissez une compagnie pour afficher l’activité de ses agences.')).toBeInTheDocument();
    expect(requests.some((r) => r.pathname.startsWith('/api/v1/stats/agencies'))).toBe(false);
  });
});
