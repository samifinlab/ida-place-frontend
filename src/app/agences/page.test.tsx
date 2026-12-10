import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetchRequests, mockFetchRouter, renderWithProviders } from '@/test/render';
import { AgencyStatsResponse, MeResponse } from '@/lib/types';
import AgencesPage from './page';

const pushMock = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  usePathname: () => '/agences',
  useRouter: () => ({ push: pushMock, replace: vi.fn(), back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const ME_CORRESPONDANT: MeResponse = {
  user: { id: 'u-corr', name: 'Correspondant SAA', email: 'c@saa.dz' },
  role: 'CORRESPONDANT_IDA',
  privileges: ['accountCreate', 'refedit', 'synth'],
  company: 'SAA',
};
const ME_OPERATEUR: MeResponse = { user: { id: 'u-op', name: 'Opérateur', email: 'op@finlab.dz' }, role: 'OPERATEUR_PLACE', privileges: [] };
const ME_AGENCE: MeResponse = {
  user: { id: 'u-ag', name: 'Agent Sétif', email: 'a@saa.dz' },
  role: 'AGENCE',
  privileges: ['matchDecide', 'exchange', 'insert', 'import', 'remind'],
  company: 'SAA',
  agency: 'AG-19-01',
};

function stats(overrides: Partial<AgencyStatsResponse> = {}): AgencyStatsResponse {
  return {
    company: 'SAA',
    generatedAt: '2026-11-24T08:00:00.000Z',
    agencies: [
      {
        code: 'AG-19-01',
        name: 'SAA Sétif',
        type: 'AG',
        wilaya: '19',
        status: 'ACTIF',
        accounts: 3,
        activeAccounts: 2,
        claims: 12,
        claimsEligible: 9,
        claimsLast30d: 4,
        matched: 7,
        recoursOpen: 2,
        recoursClosed: 5,
        amountClaimed: 1_250_000,
        lastActivityAt: '2026-11-20T10:00:00.000Z',
      },
      {
        code: 'DR-16',
        name: 'SAA Direction régionale Alger',
        type: 'DR',
        status: 'SUSPENDU',
        accounts: 1,
        activeAccounts: 1,
        claims: 3,
        claimsEligible: 1,
        claimsLast30d: 0,
        matched: 1,
        recoursOpen: 1,
        recoursClosed: 0,
        amountClaimed: 0,
      },
    ],
    unassigned: { claims: 6, claimsEligible: 2 },
    ...overrides,
  };
}

beforeEach(() => pushMock.mockReset());
afterEach(() => vi.unstubAllGlobals());

const WILAYAS = [
  { code: '16', name: 'Alger' },
  { code: '19', name: 'Sétif' },
];

/** Liste avec recherche (`SearchSelect`) : ouvre la liste puis choisit l'option. */
function pickOption(trigger: HTMLElement, option: string | RegExp) {
  fireEvent.click(trigger);
  fireEvent.mouseDown(within(screen.getByRole('listbox')).getByRole('option', { name: option }));
}

/** Champ « Rechercher… » de la liste ouverte. */
function searchInput(): HTMLElement {
  return screen.getByRole('combobox', { name: /Rechercher/ });
}

/** Options proposées par une liste avec recherche (la liste est refermée ensuite). */
function listedOptions(trigger: HTMLElement): string[] {
  fireEvent.click(trigger);
  const names = within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent ?? '');
  fireEvent.keyDown(searchInput(), { key: 'Escape' });
  return names;
}

/** Agences supplémentaires (pagination, filtres). */
function extraAgencies(n: number): AgencyStatsResponse['agencies'] {
  return Array.from({ length: n }, (_, i) => ({
    code: `AG-16-${String(i + 1).padStart(2, '0')}`,
    name: `SAA Alger ${i + 1}`,
    type: 'AG' as const,
    wilaya: '16',
    status: 'ACTIF',
    accounts: 1,
    activeAccounts: 1,
    claims: 0,
    claimsEligible: 0,
    claimsLast30d: 0,
    matched: 0,
    recoursOpen: 0,
    recoursClosed: 0,
    amountClaimed: 0,
  }));
}

/** Retour client 24/11 (convention IDA : confrontation par les agences), refonte d'après la vidéo du 29/11. */
describe('AgencesPage : « Mes agences »', () => {
  it('correspondant : vue épurée (sans tuiles), mêmes colonnes que l’administration (code, nom, compagnie, wilaya, contact, statut) ; une ligne ouvre la fiche, au clic comme au clavier', async () => {
    const asked: URLSearchParams[] = [];
    mockFetchRouter((pathname, url) => {
      if (pathname === '/api/v1/me') return ME_CORRESPONDANT;
      if (pathname === '/api/v1/referential/wilayas') return WILAYAS;
      if (pathname === '/api/v1/stats/agencies') {
        asked.push(url.searchParams);
        return stats();
      }
      // Contact lu au référentiel (les statistiques n'en portent pas).
      if (pathname === '/api/v1/referential/agencies')
        return {
          page: 1,
          total: 1,
          items: [{ id: 'a1', companyId: 'c-saa', code: 'AG-19-01', name: 'SAA Sétif', type: 'AG', status: 'ACTIF', manager: 'Karim Benali', email: 'setif@saa.dz', phone: '+213 36 00 00 00' }],
        };
      return undefined;
    });

    renderWithProviders(<AgencesPage />);

    await waitFor(() => expect(screen.getByText('SAA Sétif')).toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'Mes agences' })).toBeInTheDocument();
    expect(screen.getByText('Agences de la compagnie et leur activité.')).toBeInTheDocument();
    // Compagnie imposée par le jeton : aucun paramètre, aucun sélecteur de compagnie.
    expect(asked[0].get('company')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Compagnie' })).not.toBeInTheDocument();

    // Vue compagnie épurée : ni tuiles de synthèse, ni note sur les dossiers sans agence.
    expect(document.querySelector('.kpi')).toBeNull();
    expect(document.querySelector('.ag-unassigned-note')).toBeNull();

    const headers = within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent);
    // « Actions » (Modifier) : le correspondant a le privilège `refedit`.
    // Mêmes colonnes que l'onglet « Agences » de l'administration ; ni compteurs, ni colonne « Ouvrir ».
    expect(headers).toEqual(['Code', 'Nom', 'Compagnie', 'Wilaya', 'Contact', 'Statut', 'Actions']);

    await waitFor(() => expect(within(screen.getByRole('row', { name: /AG-19-01 · SAA Sétif/ })).getByText('19 · Sétif')).toBeInTheDocument());
    const row = screen.getByRole('row', { name: /AG-19-01 · SAA Sétif/ });
    await waitFor(() => expect(within(row).getByText('Karim Benali')).toBeInTheDocument());
    const cells = within(row).getAllByRole('cell').map((c) => c.textContent);
    // Code, nom, compagnie (logo + code), wilaya (« 19 · Sétif », point médian), contact (responsable puis e-mail · téléphone), statut.
    expect(cells.slice(0, 6)).toEqual(['AG-19-01', 'SAA Sétif', 'SAA', '19 · Sétif', 'Karim Benalisetif@saa.dz · +213 36 00 00 00', 'Actif']);
    expect(row.textContent).not.toContain('—');
    // Sans fiche au référentiel ni wilaya : « Non renseigné ».
    const dr = screen.getByRole('row', { name: /DR-16/ });
    expect(within(dr).getByText('Suspendu')).toBeInTheDocument();
    expect(within(dr).getAllByText('Non renseigné')).toHaveLength(2);

    fireEvent.click(row);
    expect(pushMock).toHaveBeenCalledWith('/agences/AG-19-01');
    pushMock.mockReset();
    fireEvent.keyDown(screen.getByRole('row', { name: /DR-16/ }), { key: 'Enter' });
    expect(pushMock).toHaveBeenCalledWith('/agences/DR-16');
    expect(screen.getByRole('row', { name: /DR-16/ })).toHaveAttribute('tabindex', '0');

    expect(screen.getByText('1-2 sur 2 · Page 1 / 1')).toBeInTheDocument();
  });

  it('filtres : recherche par code ou nom (sans accents), wilaya, statut ; aucun résultat, puis « Effacer les filtres »', async () => {
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_CORRESPONDANT;
      if (pathname === '/api/v1/referential/wilayas') return WILAYAS;
      if (pathname === '/api/v1/stats/agencies') return stats({ agencies: [...stats().agencies, ...extraAgencies(2)] });
      return undefined;
    });

    renderWithProviders(<AgencesPage />);
    await screen.findByText('SAA Sétif');
    const rows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
    const search = () => screen.getByRole('searchbox', { name: 'Rechercher une agence' });
    expect(rows()).toHaveLength(4);

    fireEvent.change(search(), { target: { value: 'setif' } });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toHaveAccessibleName(/AG-19-01/);
    fireEvent.change(search(), { target: { value: 'ag-16' } });
    expect(rows()).toHaveLength(2);
    fireEvent.change(search(), { target: { value: '' } });

    // Wilaya : liste avec recherche ; « Toutes les wilayas » est le libellé du bouton, pas une option ; la croix l'efface.
    const wilaya = screen.getByRole('button', { name: 'Wilaya' });
    expect(wilaya).toHaveTextContent('Toutes les wilayas');
    expect(listedOptions(wilaya)).toEqual(['16 · Alger', '19 · Sétif']);
    fireEvent.click(wilaya);
    fireEvent.change(searchInput(), { target: { value: 'setif' } });
    expect(within(screen.getByRole('listbox')).getAllByRole('option').map((o) => o.textContent)).toEqual(['19 · Sétif']);
    fireEvent.keyDown(searchInput(), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    pickOption(wilaya, '16 · Alger');
    expect(rows()).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Effacer : Wilaya' }));
    expect(rows()).toHaveLength(4);
    expect(wilaya).toHaveTextContent('Toutes les wilayas');

    const status = screen.getByRole('combobox', { name: 'Statut' });
    fireEvent.change(status, { target: { value: 'SUSPENDU' } });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toHaveAccessibleName(/DR-16/);

    fireEvent.change(search(), { target: { value: 'introuvable' } });
    expect(screen.getByText('Aucune agence ne correspond à ces critères.')).toBeInTheDocument();
    expect(screen.getByText('0-0 sur 0 · Page 1 / 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Effacer les filtres' }));
    expect(rows()).toHaveLength(4);
  });

  it('pagination : 6 agences par page, « 1-6 sur 8 · Page 1 / 2 », précédent / suivant', async () => {
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_CORRESPONDANT;
      if (pathname === '/api/v1/referential/wilayas') return WILAYAS;
      if (pathname === '/api/v1/stats/agencies') return stats({ agencies: [...stats().agencies, ...extraAgencies(6)] });
      return undefined;
    });

    renderWithProviders(<AgencesPage />);
    await screen.findByText('1-6 sur 8 · Page 1 / 2');
    const previous = screen.getByRole('button', { name: 'Précédent' });
    const next = screen.getByRole('button', { name: 'Suivant' });
    expect(previous).toBeDisabled();
    fireEvent.click(next);
    expect(screen.getByText('7-8 sur 8 · Page 2 / 2')).toBeInTheDocument();
    expect(next).toBeDisabled();
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3);
    // Un filtre ramène à la première page.
    pickOption(screen.getByRole('button', { name: 'Wilaya' }), '16 · Alger');
    expect(screen.getByText('1-6 sur 6 · Page 1 / 1')).toBeInTheDocument();
  });

  it('compagnie sans agence : état vide avec appel « Créer votre première agence » (seul bouton de création), sans tableau', async () => {
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_CORRESPONDANT;
      if (pathname === '/api/v1/stats/agencies') return stats({ agencies: [], unassigned: { claims: 0, claimsEligible: 0 } });
      if (pathname === '/api/v1/referential/companies') return { items: [{ id: 'c-saa', code: 'SAA', name: 'SAA', status: 'ACTIF' }], total: 1, page: 1, pageSize: 100 };
      if (pathname.startsWith('/api/v1/referential/wilayas')) return [];
      return undefined;
    });

    renderWithProviders(<AgencesPage />);

    expect(await screen.findByText('Aucune agence pour le moment')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Créer une agence' })).not.toBeInTheDocument();
    const cta = screen.getByRole('button', { name: 'Créer votre première agence' });
    await waitFor(() => expect(cta).toBeEnabled());
    fireEvent.click(cta);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('compagnie absente du référentiel : appel de l’état vide désactivé, avec explication', async () => {
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME_CORRESPONDANT;
      if (pathname === '/api/v1/stats/agencies') return stats({ agencies: [], unassigned: { claims: 0, claimsEligible: 0 } });
      if (pathname === '/api/v1/referential/companies') return { items: [], total: 0, page: 1, pageSize: 100 };
      return undefined;
    });

    renderWithProviders(<AgencesPage />);

    const cta = await screen.findByRole('button', { name: 'Créer votre première agence' });
    await waitFor(() => expect(cta).toHaveAttribute('title', expect.stringMatching(/n’existe pas encore dans le référentiel/)));
    expect(cta).toBeDisabled();
  });

  it('aucune agence, sans privilège de référentiel : état vide sans appel à l’action', async () => {
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return { ...ME_CORRESPONDANT, privileges: ['synth'] };
      if (pathname === '/api/v1/stats/agencies') return stats({ agencies: [], unassigned: { claims: 0, claimsEligible: 0 } });
      return undefined;
    });

    renderWithProviders(<AgencesPage />);

    expect(await screen.findByText('Aucune agence pour le moment')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Créer/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Référentiel|Paramétrage/ })).not.toBeInTheDocument();
  });


  it('rôle de place : choisit la compagnie (`?company=`), la fiche garde la compagnie', async () => {
    const asked: URLSearchParams[] = [];
    mockFetchRouter((pathname, url) => {
      if (pathname === '/api/v1/me') return ME_OPERATEUR;
      if (pathname === '/api/v1/referential/companies') return { page: 1, total: 1, items: [{ id: 'co-saa', code: 'SAA', name: 'Société Algérienne d’Assurance', status: 'ACTIF' }] };
      if (pathname === '/api/v1/stats/agencies') {
        asked.push(url.searchParams);
        return stats();
      }
      return undefined;
    });

    renderWithProviders(<AgencesPage />);

    expect(await screen.findByText('Choisissez une compagnie pour afficher l’activité de ses agences.')).toBeInTheDocument();
    expect(asked).toHaveLength(0);
    // Liste des compagnies avec logo et recherche.
    const select = screen.getByRole('button', { name: 'Compagnie' });
    await waitFor(() => expect(select).toBeEnabled());
    pickOption(select, /Société Algérienne/);

    await waitFor(() => expect(screen.getByText('SAA Sétif')).toBeInTheDocument());
    expect(asked[0].get('company')).toBe('SAA');
    fireEvent.click(screen.getByRole('row', { name: /AG-19-01/ }));
    expect(pushMock).toHaveBeenCalledWith('/agences/AG-19-01?company=SAA');
    expect(screen.getByRole('link', { name: 'Voir ces dossiers' })).toHaveAttribute('href', '/dossiers?company=SAA&agency=NONE');
  });

  it('erreur de chargement : message et « Réessayer »', async () => {
    mockFetchRouter((pathname) => (pathname === '/api/v1/me' ? ME_CORRESPONDANT : undefined));

    renderWithProviders(<AgencesPage />);

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
  });

  it('compte AGENCE (moindre privilège) : ni liste ni statistiques de la compagnie, seulement un lien vers SA fiche', async () => {
    const paths: string[] = [];
    mockFetchRouter((pathname) => {
      paths.push(pathname);
      return pathname === '/api/v1/me' ? ME_AGENCE : undefined;
    });

    renderWithProviders(<AgencesPage />);

    await waitFor(() => expect(screen.getByText(/réservé à la supervision de la compagnie/)).toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'Ouvrir la fiche de mon agence' })).toHaveAttribute('href', '/agences/AG-19-01');
    expect(screen.getByRole('link', { name: 'Aller à mon accueil' })).toHaveAttribute('href', '/matching');
    expect(screen.queryByRole('button', { name: /Créer une agence/ })).not.toBeInTheDocument();
    expect(paths).not.toContain('/api/v1/stats/agencies');
  });
});

/** Retour client 26/11 — « Mes agences » : bouton « Créer une agence », code agence obligatoire et propre à chaque agence. */
describe('AgencesPage — création d’une agence par la compagnie', () => {
  const SAA = { id: '11111111-1111-4111-8111-111111111111', code: 'SAA', name: 'SAA Assurances', status: 'ACTIF' };
  function route(me: MeResponse, posted: unknown[] = []) {
    mockFetchRequests(({ method, pathname, body }) => {
      const ok = (b: unknown) => ({ body: b });
      if (pathname === '/api/v1/me') return ok(me);
      if (pathname === '/api/v1/stats/agencies') return ok(stats());
      if (pathname === '/api/v1/referential/companies') return ok({ items: [SAA], total: 1, page: 1, pageSize: 100 });
      if (pathname === '/api/v1/referential/agencies' && method === 'POST') {
        posted.push(body);
        return ok({ id: 'new', companyId: SAA.id, code: 'AG-19-02', name: 'SAA El Eulma', type: 'AG', status: 'ACTIF' });
      }
      if (pathname === '/api/v1/referential/agencies') return ok({ items: [{ id: 'a1', companyId: SAA.id, code: 'AG-19-01', name: 'SAA Sétif', type: 'AG', status: 'ACTIF' }], total: 1, page: 1, pageSize: 100 });
      if (pathname.startsWith('/api/v1/referential/wilayas')) return ok([]);
      return undefined;
    });
  }

  it('correspondant (refedit) : le bouton ouvre le formulaire, compagnie verrouillée ; un code déjà pris bloque l’enregistrement', async () => {
    const posted: unknown[] = [];
    route(ME_CORRESPONDANT, posted);
    renderWithProviders(<AgencesPage />);
    const createBtn = await screen.findByRole('button', { name: /Créer une agence/ });
    await waitFor(() => expect(createBtn).toBeEnabled()); // activé une fois l'identifiant de la compagnie connu
    fireEvent.click(createBtn);
    const dialog = await screen.findByRole('dialog');
    const code = within(dialog).getByLabelText(/Code agence/);
    const name = within(dialog).getByLabelText(/^Nom/);
    fireEvent.change(name, { target: { value: 'SAA El Eulma' } });
    fireEvent.change(code, { target: { value: 'ag-19-01' } });
    // « Enregistrer » n'est jamais désactivé : l'envoi valide le formulaire et affiche l'erreur sous le champ, sans appel.
    const save = within(dialog).getByRole('button', { name: /Enregistrer/ });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    expect(await within(dialog).findByText(/déjà utilisé dans votre compagnie/)).toBeInTheDocument();
    expect(posted).toHaveLength(0);
    fireEvent.change(code, { target: { value: 'AG-19-02' } });
    fireEvent.click(save);
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ companyId: SAA.id, code: 'AG-19-02', name: 'SAA El Eulma' });
  });

  it('formulaire en deux groupes (agence, contact facultatif), sans niveau ni rattachement ; envoi type AG sans parent, téléphone avec l’indicatif +213', async () => {
    const posted: unknown[] = [];
    route(ME_CORRESPONDANT, posted);
    renderWithProviders(<AgencesPage />);
    const createBtn = await screen.findByRole('button', { name: /Créer une agence/ });
    await waitFor(() => expect(createBtn).toBeEnabled()); // activé une fois l'identifiant de la compagnie connu
    fireEvent.click(createBtn);
    const dialog = await screen.findByRole('dialog');
    // Champs : code, nom, wilaya ; contact : responsable, téléphone, e-mail, adresse (compagnie imposée, non affichée).
    for (const label of [/Code agence/, /^Nom/, 'Wilaya', 'Responsable', 'Téléphone', 'E-mail', 'Adresse']) expect(within(dialog).getByLabelText(label)).toBeInTheDocument();
    expect(within(dialog).getByText('+213')).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Compagnie')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('radio')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Niveau dans l’organisation')).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Rattachement')).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Position/)).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/une seule Direction générale/)).not.toBeInTheDocument();
    // Bouton « Enregistrer » du design system (arrondi, comme « Créer une agence »).
    const save = within(dialog).getByRole('button', { name: /Enregistrer/ });
    expect(save).toHaveClass('btn-primary');

    fireEvent.change(within(dialog).getByLabelText(/Code agence/), { target: { value: '0444' } });
    fireEvent.change(within(dialog).getByLabelText(/^Nom/), { target: { value: 'SAA Bordj' } });
    fireEvent.change(within(dialog).getByLabelText('Téléphone'), { target: { value: '35 00 00 00' } });
    fireEvent.click(save);
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({ companyId: SAA.id, code: '0444', name: 'SAA Bordj', type: 'AG', phone: '+213 35 00 00 00' });
  });

  it('sans le privilège refedit : pas de bouton', async () => {
    route({ ...ME_CORRESPONDANT, privileges: ['accountCreate', 'synth'] });
    renderWithProviders(<AgencesPage />);
    await screen.findByText('SAA Sétif');
    expect(screen.queryByRole('button', { name: /Créer une agence/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Modifier l'agence/ })).not.toBeInTheDocument();
  });

  it('correspondant (refedit) : « Modifier » ouvre le formulaire de l’agence (sans ouvrir sa fiche) et envoie la modification', async () => {
    const updates: unknown[] = [];
    mockFetchRequests(({ method, pathname, body }) => {
      const ok = (b: unknown) => ({ body: b });
      if (pathname === '/api/v1/me') return ok(ME_CORRESPONDANT);
      if (pathname === '/api/v1/stats/agencies') return ok(stats());
      if (pathname === '/api/v1/referential/companies') return ok({ items: [SAA], total: 1, page: 1, pageSize: 100 });
      if (pathname === '/api/v1/referential/agencies/a1' && method === 'PUT') {
        updates.push(body);
        return ok({ id: 'a1', companyId: SAA.id, code: 'AG-19-01', name: 'SAA Sétif Centre', type: 'AG', status: 'ACTIF' });
      }
      if (pathname === '/api/v1/referential/agencies') return ok({ items: [{ id: 'a1', companyId: SAA.id, code: 'AG-19-01', name: 'SAA Sétif', type: 'AG', status: 'ACTIF' }], total: 1, page: 1, pageSize: 100 });
      if (pathname.startsWith('/api/v1/referential/wilayas')) return ok([]);
      return undefined;
    });
    pushMock.mockReset();
    renderWithProviders(<AgencesPage />);

    fireEvent.click(await screen.findByRole('button', { name: "Modifier l'agence AG-19-01" }));
    expect(pushMock).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    const name = within(dialog).getByLabelText(/^Nom/);
    expect(name).toHaveValue('SAA Sétif');
    fireEvent.change(name, { target: { value: 'SAA Sétif Centre' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /Enregistrer/ }));
    await waitFor(() => expect(updates).toHaveLength(1));
    expect(updates[0]).toMatchObject({ name: 'SAA Sétif Centre' });
  });
});
