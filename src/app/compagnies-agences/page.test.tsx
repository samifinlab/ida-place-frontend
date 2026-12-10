import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetchRequests, renderWithProviders } from '@/test/render';
import { AgencyView, CompanyListItem, MeResponse } from '@/lib/types';
import ReferentialPage from './page';

const replaceMock = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  usePathname: () => '/compagnies-agences',
  useRouter: () => ({ push: vi.fn(), replace: replaceMock, back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const ME_ADMIN: MeResponse = { user: { id: 'u-adm', name: 'Admin', email: 'admin@finlab.dz' }, role: 'ADMIN_UAR', privileges: ['admin', 'refedit', 'onboardCompany'] };
const ME_COMPANY: MeResponse = {
  user: { id: 'u-corr', name: 'Correspondant SAA', email: 'c@saa.dz' },
  role: 'CORRESPONDANT_IDA',
  privileges: ['accountCreate', 'refedit', 'synth'],
  company: 'SAA',
};
const ME_COMMISSION: MeResponse = { user: { id: 'u-com', name: 'Commission', email: 'm@uar.dz' }, role: 'MEMBRE_COMMISSION', privileges: ['decide', 'synth'] };
const ME_AGENCE: MeResponse = {
  user: { id: 'u-ag', name: 'Agent', email: 'a@saa.dz' },
  role: 'AGENCE',
  privileges: ['matchDecide', 'exchange', 'insert', 'import', 'remind'],
  company: 'SAA',
  agency: 'AG-19-01',
};

const SAA = { id: 'c-saa', code: 'SAA', name: "Société Nationale d'Assurance", color: '#F7A600', kind: 'INSURER', status: 'ACTIF' } as CompanyListItem;
const CAAT = { id: 'c-caat', code: 'CAAT', name: 'Compagnie Algérienne des Assurances', color: '#0072BC', kind: 'INSURER', status: 'ACTIF' } as CompanyListItem;
const AG_SAA = { id: 'a-1', code: 'AG-19-01', name: 'Agence Sétif', type: 'AG', companyId: 'c-saa', wilayaCode: '19', status: 'ACTIF' } as AgencyView;

type Req = { method: string; pathname: string; url: URL; body: unknown };

function mockApi(me: MeResponse, onRequest?: (req: Req) => { status?: number; body: unknown } | undefined) {
  return mockFetchRequests((req) => {
    const custom = onRequest?.(req);
    if (custom) return custom;
    if (req.pathname === '/api/v1/me') return { body: me };
    if (req.pathname === '/api/v1/referential/companies') return { body: { page: 1, total: 2, items: [SAA, CAAT] } };
    if (req.pathname === '/api/v1/referential/agencies') return { body: { page: 1, total: 1, items: [AG_SAA] } };
    if (req.pathname === '/api/v1/referential/wilayas') return { body: [] };
    return undefined;
  });
}

describe('Compagnies & agences (/referential)', () => {
  beforeEach(() => {
    replaceMock.mockReset();
    // jsdom n'implémente pas les URL d'objets (aperçu du logo).
    URL.createObjectURL = vi.fn(() => 'blob:logo');
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('administrateur : onglets Compagnies et Agences, sans les anciennes sections', async () => {
    mockApi(ME_ADMIN);
    renderWithProviders(<ReferentialPage />);

    expect(await screen.findByText("Société Nationale d'Assurance")).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Compagnies & agences' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Compagnies adhérentes' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Agences' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /nouvel adhérent/i })).toBeInTheDocument();
    for (const removed of [/experts/i, /calendrier/i, /barème/i, /irsam/i, /populations/i]) {
      expect(screen.queryByText(removed)).not.toBeInTheDocument();
    }
  });

  it('administrateur : crée une compagnie (POST /referential/companies)', async () => {
    const posted: unknown[] = [];
    mockApi(ME_ADMIN, (req) => {
      if (req.method === 'POST' && req.pathname === '/api/v1/referential/companies') {
        posted.push(req.body);
        return { status: 201, body: { ...SAA, id: 'c-new', code: 'NEW', name: 'Nouvelle' } };
      }
      return undefined;
    });
    renderWithProviders(<ReferentialPage />);

    fireEvent.click(await screen.findByRole('button', { name: /nouvel adhérent/i }));
    fireEvent.change(screen.getByLabelText('Code *'), { target: { value: 'new' } });
    fireEvent.change(screen.getByLabelText('Raison sociale *'), { target: { value: 'Nouvelle' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ code: 'NEW', name: 'Nouvelle' });
    // La couleur des pastilles est attribuée par l'API ; plus de raison sociale arabe.
    expect(posted[0]).not.toHaveProperty('color');
    expect(posted[0]).not.toHaveProperty('nameAr');
  });

  it('administrateur : formulaire en deux groupes, code et raison sociale obligatoires, sans couleur ni nom arabe', async () => {
    mockApi(ME_ADMIN);
    renderWithProviders(<ReferentialPage />);

    fireEvent.click(await screen.findByRole('button', { name: /nouvel adhérent/i }));
    const company = screen.getByRole('group', { name: 'Compagnie' });
    const correspondent = screen.getByRole('group', { name: 'Correspondant' });
    expect(within(company).getByLabelText('Code *')).toBeRequired();
    expect(within(company).getByLabelText('Raison sociale *')).toBeRequired();
    expect(within(company).getByLabelText('Logo')).toHaveAttribute('type', 'file');
    expect(within(correspondent).getByLabelText('Nom et prénom')).toBeInTheDocument();
    expect(within(correspondent).getByLabelText('Téléphone')).toBeInTheDocument();
    expect(within(correspondent).getByLabelText('Email')).toBeInTheDocument();
    expect(screen.queryByLabelText(/couleur/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/arabe/i)).not.toBeInTheDocument();

    // « Enregistrer » n'est jamais désactivé : l'envoi valide le formulaire et affiche les erreurs sous les champs.
    const submit = screen.getByRole('button', { name: 'Enregistrer' });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    expect(await screen.findByText('Le code est obligatoire.')).toBeInTheDocument();
    expect(screen.getByText('La raison sociale est obligatoire.')).toBeInTheDocument();
    expect(screen.getByLabelText('Code *')).toHaveAttribute('aria-invalid', 'true');

    fireEvent.change(screen.getByLabelText('Code *'), { target: { value: 'TOOLONG' } });
    fireEvent.change(screen.getByLabelText('Raison sociale *'), { target: { value: '   ' } });
    expect(await screen.findByText('Le code doit contenir 2 à 4 lettres majuscules ou chiffres.')).toBeInTheDocument();
    expect(screen.getByText('La raison sociale est obligatoire.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Téléphone'), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'pas-un-email' } });
    expect(await screen.findByText('Numéro de téléphone invalide.')).toBeInTheDocument();
    expect(screen.getByText('Adresse email invalide.')).toBeInTheDocument();
  });

  it('administrateur : le logo choisi est envoyé après la création (POST /referential/companies/:id/logo)', async () => {
    const fetchMock = mockApi(ME_ADMIN, (req) => {
      if (req.method === 'POST' && req.pathname === '/api/v1/referential/companies') return { status: 201, body: { ...SAA, id: 'c-new', code: 'NEW', name: 'Nouvelle' } };
      if (req.method === 'POST' && req.pathname === '/api/v1/referential/companies/c-new/logo') return { status: 201, body: { ...SAA, id: 'c-new' } };
      return undefined;
    });
    renderWithProviders(<ReferentialPage />);

    fireEvent.click(await screen.findByRole('button', { name: /nouvel adhérent/i }));
    fireEvent.change(screen.getByLabelText('Code *'), { target: { value: 'NEW' } });
    fireEvent.change(screen.getByLabelText('Raison sociale *'), { target: { value: 'Nouvelle' } });
    const logo = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'logo.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Logo'), { target: { files: [logo] } });
    // Nom du fichier et taille sous l'aperçu (« logo.png · 0 Ko »).
    expect(await screen.findByText(/logo.png/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));

    await waitFor(() => {
      const upload = fetchMock.mock.calls.find(([input, init]) => String(input).endsWith('/referential/companies/c-new/logo') && init?.method === 'POST');
      expect(upload).toBeDefined();
      expect((upload![1]!.body as FormData).get('file')).toBe(logo);
    });
  });

  it('administrateur : un logo trop lourd ou au mauvais format est refusé avant l’envoi', async () => {
    mockApi(ME_ADMIN);
    renderWithProviders(<ReferentialPage />);

    fireEvent.click(await screen.findByRole('button', { name: /nouvel adhérent/i }));
    const svg = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' });
    fireEvent.change(screen.getByLabelText('Logo'), { target: { files: [svg] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Format non pris en charge');

    const big = new File([new Uint8Array(1024 * 1024 + 1)], 'big.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('Logo'), { target: { files: [big] } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Image trop lourde');
    expect(screen.queryByText('big.png')).not.toBeInTheDocument();
  });

  it('administrateur : onglet Agences avec filtre par compagnie et bouton de création', async () => {
    mockApi(ME_ADMIN);
    renderWithProviders(<ReferentialPage />);

    fireEvent.click(await screen.findByRole('tab', { name: 'Agences' }));
    expect(await screen.findByText('Agence Sétif')).toBeInTheDocument();
    expect(screen.getByLabelText('Compagnie')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /nouvelle agence/i })).toBeEnabled();
  });

  it('erreur du serveur rattachée à un champ : message sous le champ, aucune alerte en double', async () => {
    mockApi(ME_ADMIN, (req) => {
      if (req.method === 'POST' && req.pathname === '/api/v1/referential/companies')
        return { status: 409, body: { code: 'CODE_COMPAGNIE_EXISTANT', message: 'Code déjà pris', details: { fields: [{ field: 'code', rule: 'unique', message: 'Code déjà pris' }] } } };
      return undefined;
    });
    renderWithProviders(<ReferentialPage />);

    fireEvent.click(await screen.findByRole('button', { name: /nouvel adhérent/i }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Code *'), { target: { value: 'SAA' } });
    fireEvent.change(within(dialog).getByLabelText('Raison sociale *'), { target: { value: 'Doublon' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));

    expect(await within(dialog).findByText('Ce code est déjà utilisé par une autre compagnie.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Code *')).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('erreur du serveur sans champ : alerte dans la fenêtre (jamais un toast), le formulaire reste ouvert', async () => {
    mockApi(ME_ADMIN, (req) => {
      if (req.method === 'POST' && req.pathname === '/api/v1/referential/companies') return { status: 500, body: { code: 'INTERNAL', message: 'boom' } };
      return undefined;
    });
    renderWithProviders(<ReferentialPage />);

    fireEvent.click(await screen.findByRole('button', { name: /nouvel adhérent/i }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Code *'), { target: { value: 'NEW' } });
    fireEvent.change(within(dialog).getByLabelText('Raison sociale *'), { target: { value: 'Nouvelle' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));

    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(within(dialog).getByLabelText('Code *')).toHaveValue('NEW');
  });

  it('clic en dehors de la fenêtre : le formulaire reste ouvert, la saisie est conservée', async () => {
    mockApi(ME_ADMIN);
    renderWithProviders(<ReferentialPage />);

    fireEvent.click(await screen.findByRole('button', { name: /nouvel adhérent/i }));
    fireEvent.change(screen.getByLabelText('Raison sociale *'), { target: { value: 'Brouillon' } });
    fireEvent.click(document.querySelector('.ovl')!);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByLabelText('Raison sociale *')).toHaveValue('Brouillon');
  });

  it('tableau des compagnies : logo à part, code, nom, correspondant, nombre d’agences, statut, Modifier / Supprimer', async () => {
    mockApi(ME_ADMIN, (req) => {
      if (req.pathname === '/api/v1/referential/companies')
        return {
          body: {
            page: 1,
            total: 1,
            items: [{ ...SAA, correspondentName: 'Amina K.', correspondentEmail: 'ida@saa.dz', agencyCount: 3, createdAt: '2026-01-15T00:00:00.000Z' }],
          },
        };
      return undefined;
    });
    renderWithProviders(<ReferentialPage />);

    const row = (await screen.findByText("Société Nationale d'Assurance")).closest('tr')!;
    const headers = within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers.slice(0, 3)).toEqual(['Logo', 'Code', 'Nom']);
    expect(within(row).getByText('SAA')).toHaveClass('rf-code');
    expect(within(row).getByText('Amina K.')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Modifier SAA' })).toHaveClass('btn-outline');
    expect(within(row).getByRole('button', { name: 'Supprimer SAA' })).toHaveClass('btn-danger');
  });

  it('suppression d’une compagnie : confirmée par la saisie de son code, puis DELETE', async () => {
    const deleted: string[] = [];
    mockApi(ME_ADMIN, (req) => {
      if (req.method === 'DELETE') {
        deleted.push(req.pathname);
        return { status: 204, body: undefined };
      }
      return undefined;
    });
    renderWithProviders(<ReferentialPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Supprimer SAA' }));
    const dialog = screen.getByRole('dialog', { name: 'Supprimer la compagnie' });
    expect(within(dialog).getByText(/et ses agences seront supprimées/)).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Supprimer définitivement' });
    expect(confirm).toBeDisabled();
    const input = within(dialog).getByLabelText('Pour confirmer, saisissez le code : SAA');
    fireEvent.change(input, { target: { value: 'CAAT' } });
    expect(confirm).toBeDisabled();
    // Casse ignorée.
    fireEvent.change(input, { target: { value: 'saa' } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);

    await waitFor(() => expect(deleted).toEqual(['/api/v1/referential/companies/c-saa']));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('suppression refusée (compagnie utilisée, 409) : raison affichée dans la fenêtre, qui reste ouverte', async () => {
    mockApi(ME_ADMIN, (req) => {
      if (req.method === 'DELETE') return { status: 409, body: { code: 'COMPAGNIE_UTILISEE', message: 'used' } };
      return undefined;
    });
    renderWithProviders(<ReferentialPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Supprimer CAAT' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(/saisissez le code : CAAT/), { target: { value: 'CAAT' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Supprimer définitivement' }));

    expect(await within(dialog).findByText('Cette compagnie a des dossiers ou des recours : elle ne peut pas être supprimée.')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('recherche des compagnies par code ou nom : envoyée à l’API (`q`), retour à la page 1', async () => {
    const queries: (string | null)[] = [];
    mockApi(ME_ADMIN, (req) => {
      if (req.pathname === '/api/v1/referential/companies') {
        queries.push(req.url.searchParams.get('q'));
        const q = req.url.searchParams.get('q');
        return { body: { page: 1, total: q ? 1 : 2, items: q ? [CAAT] : [SAA, CAAT] } };
      }
      return undefined;
    });
    renderWithProviders(<ReferentialPage />);

    await screen.findByText("Société Nationale d'Assurance");
    fireEvent.change(screen.getByRole('searchbox', { name: 'Rechercher une compagnie' }), { target: { value: '  caat ' } });
    await waitFor(() => expect(queries).toContain('caat'));
    await waitFor(() => expect(screen.queryByText("Société Nationale d'Assurance")).not.toBeInTheDocument());
    expect(screen.getByText('Compagnie Algérienne des Assurances')).toBeInTheDocument();
  });

  it('bouton de création en haut de page : « Nouvel adhérent » ou « Nouvelle agence » selon l’onglet', async () => {
    mockApi(ME_ADMIN);
    renderWithProviders(<ReferentialPage />);

    expect(await screen.findByRole('button', { name: 'Nouvel adhérent' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Agences' }));
    const create = await screen.findByRole('button', { name: 'Nouvelle agence' });
    expect(screen.queryByRole('button', { name: 'Nouvel adhérent' })).not.toBeInTheDocument();
    fireEvent.click(create);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('group', { name: 'Agence' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Compagnie/)).toBeInTheDocument();
  });

  it('onglet Agences : mêmes colonnes que « Mes agences », compagnie avec son code sous le logo, filtre par compagnie avec logo', async () => {
    const companyIds: (string | null)[] = [];
    mockApi(ME_ADMIN, (req) => {
      if (req.pathname === '/api/v1/referential/agencies') {
        companyIds.push(req.url.searchParams.get('companyId'));
        const items = req.url.searchParams.get('companyId') === 'c-caat' ? [] : [{ ...AG_SAA, manager: 'Karim Benali', email: 'setif@saa.dz' }];
        return { body: { page: 1, total: items.length, items } };
      }
      if (req.pathname === '/api/v1/referential/wilayas') return { body: [{ code: '19', name: 'Sétif' }] };
      return undefined;
    });
    renderWithProviders(<ReferentialPage />);

    fireEvent.click(await screen.findByRole('tab', { name: 'Agences' }));
    const row = (await screen.findByText('Agence Sétif')).closest('tr')!;
    const headers = within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual(['Code', 'Nom', 'Compagnie', 'Wilaya', 'Contact', 'Statut', 'Actions']);
    await waitFor(() => expect(within(row).getByText('19 · Sétif')).toBeInTheDocument());
    expect(row.querySelector('.co-chip-code')).toHaveTextContent('SAA');
    expect(within(row).getByText('Karim Benali')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: "Modifier l'agence AG-19-01" })).toBeInTheDocument();

    // Filtre : liste des compagnies avec recherche ; « Toutes les compagnies » est le libellé du bouton, pas une option.
    const filter = screen.getByRole('button', { name: 'Compagnie' });
    expect(filter).toHaveTextContent('Toutes les compagnies');
    fireEvent.click(filter);
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(2);
    fireEvent.mouseDown(screen.getByRole('option', { name: /Compagnie Algérienne/ }));
    await waitFor(() => expect(companyIds).toContain('c-caat'));
    await waitFor(() => expect(screen.queryByText('Agence Sétif')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Effacer : Compagnie' }));
    expect(await screen.findByText('Agence Sétif')).toBeInTheDocument();
  });

  it('suppression d’une agence : confirmée par son code, puis DELETE /referential/agencies/:id', async () => {
    const deleted: string[] = [];
    mockApi(ME_ADMIN, (req) => {
      if (req.method === 'DELETE') {
        deleted.push(req.pathname);
        return { status: 204, body: undefined };
      }
      return undefined;
    });
    renderWithProviders(<ReferentialPage />);

    fireEvent.click(await screen.findByRole('tab', { name: 'Agences' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Supprimer AG-19-01' }));
    const dialog = screen.getByRole('dialog', { name: "Supprimer l'agence" });
    fireEvent.change(within(dialog).getByLabelText(/saisissez le code : AG-19-01/), { target: { value: 'ag-19-01' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Supprimer définitivement' }));
    await waitFor(() => expect(deleted).toEqual(['/api/v1/referential/agencies/a-1']));
  });

  it.each([
    // Une compagnie gère ses agences depuis « Mes agences » : cet écran est réservé à l'administrateur.
    ['compagnie', ME_COMPANY],
    ['commission', ME_COMMISSION],
    ['agence', ME_AGENCE],
  ])('rôle %s : accès refusé et renvoi vers son accueil', async (_label, me) => {
    mockApi(me);
    renderWithProviders(<ReferentialPage />);

    expect(await screen.findByText('Accès réservé')).toBeInTheDocument();
    await waitFor(() => expect(replaceMock).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /nouvelle agence/i })).not.toBeInTheDocument();
  });
});
