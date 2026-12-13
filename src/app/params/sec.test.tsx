import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MeResponse, PlaceUser } from '@/lib/types';
import { FetchRequest, mockFetchRequests, renderWithProviders } from '@/test/render';
import ParamsPage from './page';

/**
 * SEC-25 / SEC-44 — administration : `companyId` est un code compagnie,
 * obligatoire pour un rôle compagnie et absent pour un rôle place ; un
 * privilège de place refusé à un rôle compagnie (403 PRIVILEGE_RESERVE_PLACE)
 * est expliqué.
 */

const ADMIN: MeResponse = { user: { id: 'u-admin', name: 'Admin', email: 'admin@uar.dz' }, role: 'ADMIN_UAR', privileges: ['admin'] };

const USER: PlaceUser = {
  id: '5c1f7a52-2222-4222-8222-000000000001',
  name: 'Nadia',
  email: 'nadia@caat.dz',
  role: 'CORRESPONDANT_IDA',
  companyId: 'CAAT',
  active: true,
  grant: [],
  revoke: [],
};

const COMPANIES = {
  page: 1,
  total: 2,
  items: [
    { id: '3b6f2c1e-0c1a-4a7e-8c01-00000000ca01', code: 'CAAT', name: 'CAAT Assurance', color: '#1F4FA3', kind: 'INSURER', status: 'ACTIF' },
    { id: '3b6f2c1e-0c1a-4a7e-8c01-00000000ca02', code: 'SAA', name: 'SAA Assurances', color: '#C99A06', kind: 'INSURER', status: 'ACTIF' },
  ],
};

function mockApi(onWrite: (req: FetchRequest) => { status?: number; body: unknown } = (req) => ({ status: 201, body: { ...USER, ...(req.body as object) } })) {
  const writes: FetchRequest[] = [];
  mockFetchRequests((req) => {
    if (req.method !== 'GET') {
      writes.push(req);
      return onWrite(req);
    }
    switch (req.pathname) {
      case '/api/v1/me':
        return { body: ADMIN };
      case '/api/v1/admin/users':
        return { body: { page: 1, total: 1, items: [USER] } };
      // Q3, avis expert 30/11 : rôles prédéfinis proposés par le serveur (sans TRESORIER).
      case '/api/v1/admin/users/profiles':
        // Profils prédéfinis, client 30/11 : quatre profils.
        return { body: { roles: ['ADMIN_UAR', 'CORRESPONDANT_IDA', 'AGENCE', 'MEMBRE_COMMISSION'], privileges: [], matrix: {}, grantable: [], derogations: false, manage: true } };
      case '/api/v1/referential/companies':
        return { body: COMPANIES };
      default:
        return undefined;
    }
  });
  return writes;
}

async function openCreate() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Nouvel utilisateur' }));
  const dialog = screen.getByRole('dialog');
  // Champs obligatoires : libellé suivi de l'astérisque (même présentation que les fenêtres compagnie et agence).
  await user.type(within(dialog).getByLabelText('Nom *'), 'Karim');
  // Incident 24/11 : e-mail obligatoire (profil Keycloak) ; retour client 30/11 : nom d'utilisateur obligatoire.
  await user.type(within(dialog).getByLabelText('E-mail *'), 'karim@saa.dz');
  await user.type(within(dialog).getByLabelText('Nom d’utilisateur *'), 'karim.saa');
  await user.type(within(dialog).getByLabelText('Mot de passe *'), 'Provisoire-2026');
  return { user, dialog };
}

/** Liste avec recherche (compagnie, agence) : ouvre la liste puis choisit l'option. */
async function pickOption(user: ReturnType<typeof userEvent.setup>, trigger: HTMLElement, option: RegExp | string) {
  await user.click(trigger);
  fireEvent.mouseDown(within(await screen.findByRole('listbox')).getByRole('option', { name: option }));
}

/** Retours « Paramétrage » 23/11 : une suspension se confirme. */
async function confirmIfAsked(user: ReturnType<typeof userEvent.setup>) {
  const dialog = screen.queryByRole('dialog', { name: 'Confirmer la restriction' });
  if (dialog) await user.click(within(dialog).getByRole('button', { name: 'Confirmer' }));
}

describe('Paramétrage — utilisateurs (SEC-25, SEC-44)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rôle compagnie : code compagnie obligatoire (liste du référentiel), envoyé comme code', async () => {
    const writes = mockApi();
    renderWithProviders(<ParamsPage />);
    const { user, dialog } = await openCreate();

    await user.selectOptions(within(dialog).getByLabelText(/Rôle/), 'CORRESPONDANT_IDA');
    // Validation à la soumission : sans compagnie, l'erreur s'affiche sous le champ et rien n'est envoyé.
    const footerSubmit = within(screen.getByRole('dialog')).getByRole('button', { name: 'Créer' });
    await user.click(footerSubmit);
    const company = await within(dialog).findByLabelText('Compagnie *');
    await waitFor(() => expect(company).toHaveAttribute('aria-invalid', 'true'));
    expect(writes).toHaveLength(0);

    await pickOption(user, company, /SAA/);
    await user.click(footerSubmit);

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toMatchObject({
      method: 'POST',
      pathname: '/api/v1/admin/users',
      body: { name: 'Karim', email: 'karim@saa.dz', login: 'karim.saa', password: 'Provisoire-2026', role: 'CORRESPONDANT_IDA', companyId: 'SAA' },
    });
  });

  it('rôle place : aucune compagnie envoyée', async () => {
    const writes = mockApi();
    renderWithProviders(<ParamsPage />);
    const { user, dialog } = await openCreate();

    await user.selectOptions(within(dialog).getByLabelText(/Rôle/), 'ADMIN_UAR');
    expect(within(dialog).queryByLabelText(/Compagnie/)).not.toBeInTheDocument();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Créer' }));

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].body).not.toHaveProperty('companyId');
  });

  it('403 PRIVILEGE_RESERVE_PLACE : message traduit', async () => {
    mockApi(() => ({ status: 403, body: { code: 'PRIVILEGE_RESERVE_PLACE', message: 'x' } }));
    renderWithProviders(<ParamsPage />);
    const user = userEvent.setup();

    // Bascule actif/suspendu depuis la ligne : PUT /admin/users/:id (UUID), après confirmation.
    const row = (await screen.findByText('Nadia')).closest('tr')!;
    await user.click(within(row).getByRole('button', { name: /Suspendre|Activer/ }));
    await confirmIfAsked(user);
    expect(await screen.findByText('Ce privilège est réservé aux rôles de la place : il ne peut pas être accordé à un rôle compagnie.')).toBeInTheDocument();
  });

  // Q3, avis expert 30/11 : plus aucune dérogation ; trésorier fusionné dans « Compagnie ».
  it('400 DEROGATION_SUPPRIMEE : message traduit', async () => {
    mockApi(() => ({ status: 400, body: { code: 'DEROGATION_SUPPRIMEE', message: 'x' } }));
    renderWithProviders(<ParamsPage />);
    const user = userEvent.setup();

    const row = (await screen.findByText('Nadia')).closest('tr')!;
    await user.click(within(row).getByRole('button', { name: /Suspendre|Activer/ }));
    await confirmIfAsked(user);
    expect(await screen.findByText('Les privilèges ne s’accordent ni ne se retirent plus compte par compte : ils sont fixés par le rôle.')).toBeInTheDocument();
  });

  it('400 ROLE_FUSIONNE à la création : message traduit ; TRESORIER n’est pas proposé', async () => {
    mockApi(() => ({ status: 400, body: { code: 'ROLE_FUSIONNE', message: 'x' } }));
    renderWithProviders(<ParamsPage />);
    const { user, dialog } = await openCreate();

    const roleSelect = within(dialog).getByLabelText(/Rôle/);
    await waitFor(() => expect(within(roleSelect).getAllByRole('option').length).toBeGreaterThan(1));
    expect(within(roleSelect).queryByRole('option', { name: 'Trésorier' })).not.toBeInTheDocument();
    expect(within(roleSelect).getAllByRole('option').map((o) => o.getAttribute('value'))).not.toContain('TRESORIER');
    await user.selectOptions(roleSelect, 'ADMIN_UAR');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Créer' }));
    expect(await screen.findByText('Le rôle Trésorier est fusionné dans « Compagnie » : choisissez le rôle Compagnie.')).toBeInTheDocument();
  });

  it('profils prédéfinis, client 30/11 : 400 ROLE_NON_PROPOSE à la création, message traduit ; ni Opérateur de place ni Supervision proposés', async () => {
    mockApi(() => ({ status: 400, body: { code: 'ROLE_NON_PROPOSE', message: 'x' } }));
    renderWithProviders(<ParamsPage />);
    const { user, dialog } = await openCreate();

    const roleSelect = within(dialog).getByLabelText(/Rôle/);
    await waitFor(() => expect(within(roleSelect).getAllByRole('option').length).toBeGreaterThan(1));
    const values = within(roleSelect).getAllByRole('option').map((o) => o.getAttribute('value'));
    expect(values).not.toContain('OPERATEUR_PLACE');
    expect(values).not.toContain('AUDITEUR_CSA');
    await user.selectOptions(roleSelect, 'ADMIN_UAR');
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Créer' }));
    expect(await screen.findByText('Ce profil n’est plus proposé. Profils proposés : Admin FinLab, Compagnie, Agence, Commission UAR.')).toBeInTheDocument();
  });
});
