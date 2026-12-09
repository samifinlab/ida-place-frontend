import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetchRequests, renderWithProviders } from '@/test/render';
import { AgencyView, CompanyListItem, MeResponse } from '@/lib/types';
import ReferentialPage from './page';

const replaceMock = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  usePathname: () => '/referential',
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
  beforeEach(() => replaceMock.mockReset());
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
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: 'new' } });
    fireEvent.change(screen.getByLabelText('Raison sociale'), { target: { value: 'Nouvelle' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ code: 'NEW', name: 'Nouvelle' });
  });

  it('administrateur : onglet Agences avec filtre par compagnie et bouton de création', async () => {
    mockApi(ME_ADMIN);
    renderWithProviders(<ReferentialPage />);

    fireEvent.click(await screen.findByRole('tab', { name: 'Agences' }));
    expect(await screen.findByText('Agence Sétif')).toBeInTheDocument();
    expect(screen.getByLabelText('Compagnie')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /nouvelle agence/i })).toBeEnabled();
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
