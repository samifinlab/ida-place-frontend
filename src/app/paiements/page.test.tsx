import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockFetchRequests, renderWithProviders } from '@/test/render';
import { MeResponse, PaymentList, PaymentRow } from '@/lib/types';
import PaiementsPage from './page';

const ME_SAA: MeResponse = {
  user: { id: 'dev-corr', name: 'Correspondant SAA', email: 'c@saa.dz' },
  role: 'CORRESPONDANT_IDA',
  privileges: ['exchange'],
  company: 'SAA',
};
/** Retour client 29/11 : seule l'agence (celle qui a déclaré le dossier) enregistre ou annule un paiement. */
const ME_AGENCE: MeResponse = {
  user: { id: 'dev-ag', name: 'Agent SAA 0444', email: 'a@saa.dz' },
  role: 'AGENCE',
  privileges: ['exchange', 'pay'],
  company: 'SAA',
  agency: '0444',
};
const ME_PLACE: MeResponse = { user: { id: 'op', name: 'Opérateur', email: 'op@uar.dz' }, role: 'OPERATEUR_PLACE', privileges: ['pay', 'exchange'] };

function row(over: Partial<PaymentRow> = {}): PaymentRow {
  return {
    recoursId: '11111111-1111-4111-8111-111111111111',
    recoursReference: 'REC-2026-00010',
    claimId: 'clm-1',
    claimRef: 'ECN-SAA-0001',
    clientName: 'Rachid Mansouri',
    company: 'SAA',
    amount: 120_000,
    settledOn: '2026-11-01',
    dueOn: '2026-11-11',
    status: 'NON_PAYE',
    tone: 'RETARD',
    overdueDays: 3,
    canRecord: true,
    ...over,
  };
}

function list(items: PaymentRow[]): PaymentList {
  return {
    page: 1,
    total: items.length,
    items,
    today: '2026-11-14',
    counters: { total: 3, unpaid: 2, overdue: 1, dueSoon: 0, paid: 1, paidThisMonth: 1, unpaidAmount: 200_000 },
  };
}

const ROWS = [
  row(),
  row({ recoursId: '22222222-2222-4222-8222-222222222222', claimRef: 'ECN-SAA-0002', clientName: 'Hélène Benali', tone: 'NORMAL', overdueDays: undefined, remainingDays: 6, amount: 80_000 }),
  row({ recoursId: '33333333-3333-4333-8333-333333333333', claimRef: 'ECN-SAA-0003', clientName: undefined, status: 'PAYE', tone: 'PAYE', overdueDays: undefined, paidOn: '2026-11-13', paidLateDays: 2, paymentReference: 'VIR-1' }),
];

describe('PaiementsPage — suivi du paiement des assurés', () => {
  it('affiche les colonnes demandées, le délai, le retard en rouge, et les compteurs', async () => {
    mockFetchRequests(({ pathname }) => {
      if (pathname === '/api/v1/me') return { body: ME_AGENCE };
      if (pathname === '/api/v1/payments') return { body: list(ROWS) };
      return undefined;
    });
    renderWithProviders(<PaiementsPage />);
    await waitFor(() => expect(screen.getByText('ECN-SAA-0001')).toBeInTheDocument());
    for (const header of ['Date de règlement', 'N° de dossier', 'Client', 'Montant', 'État du paiement', 'Délai restant', 'Action']) {
      expect(screen.getAllByText(header).length).toBeGreaterThan(0);
    }
    const late = screen.getByText('ECN-SAA-0001').closest('tr')!;
    // Modèle de liste 16/12 : retard en rouge (« En retard de N jours ») et pastille « En retard ».
    expect(within(late).getByText('En retard de 3 jours')).toHaveClass('py-overdue');
    expect(within(late).getByText('En retard')).toBeInTheDocument();
    const soon = screen.getByText('ECN-SAA-0002').closest('tr')!;
    expect(within(soon).getByText('6 jours')).toBeInTheDocument();
    expect(within(soon).getByText('avant le 11/11/2026')).toBeInTheDocument();
    expect(within(soon).getByText('Non payé')).toBeInTheDocument();
    const paid = screen.getByText('ECN-SAA-0003').closest('tr')!;
    expect(within(paid).getByText('Payé')).toBeInTheDocument();
    // Payé : « — » ; la date de paiement reste lue par les lecteurs d'écran (et au survol).
    expect(within(paid).getByText(/Payé le 13\/11\/2026/)).toBeInTheDocument();
    expect(within(paid).queryByRole('button', { name: /Marquer payé/ })).not.toBeInTheDocument();
    expect(within(paid).getByText('Identité non renseignée')).toBeInTheDocument();
    expect(within(paid).getByRole('button', { name: /Annuler le paiement/ })).toBeInTheDocument();
    // Filtres Payés / Non payés avec compteurs
    expect(screen.getByRole('option', { name: 'Non payés (2)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Payés (1)' })).toBeInTheDocument();
    expect(screen.getByText('En retard', { selector: '.list-kpi-label' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Tous' })).toBeInTheDocument();
  });

  it('recherche et filtre transmis au serveur', async () => {
    const seen: URL[] = [];
    mockFetchRequests(({ pathname, url }) => {
      if (pathname === '/api/v1/me') return { body: ME_AGENCE };
      if (pathname === '/api/v1/payments') {
        seen.push(url);
        return { body: list(ROWS) };
      }
      return undefined;
    });
    renderWithProviders(<PaiementsPage />);
    await waitFor(() => expect(screen.getByText('ECN-SAA-0001')).toBeInTheDocument());
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'PAYE' } });
    await waitFor(() => expect(seen.some((u) => u.searchParams.get('status') === 'PAYE')).toBe(true));
    fireEvent.change(screen.getByPlaceholderText('Rechercher : dossier, client, date'), { target: { value: 'benali' } });
    await waitFor(() => expect(seen.some((u) => u.searchParams.get('q') === 'benali')).toBe(true), { timeout: 3000 });
  });

  it('Marquer payé : confirmation obligatoire, date effective envoyée, avis de retard', async () => {
    const posts: Array<{ pathname: string; body: unknown }> = [];
    mockFetchRequests(({ method, pathname, body }) => {
      if (pathname === '/api/v1/me') return { body: ME_AGENCE };
      if (pathname === '/api/v1/payments') return { body: list(ROWS) };
      if (method === 'POST') {
        posts.push({ pathname, body });
        return { body: { ...ROWS[0], status: 'PAYE' } };
      }
      return undefined;
    });
    renderWithProviders(<PaiementsPage />);
    await waitFor(() => expect(screen.getByText('ECN-SAA-0001')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Marquer payé ECN-SAA-0001/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Rachid Mansouri')).toBeInTheDocument();
    const submit = within(dialog).getByRole('button', { name: 'Confirmer le paiement' });
    expect(submit).toBeDisabled();
    const date = within(dialog).getByLabelText('Date effective de paiement');
    expect(date).toHaveValue('2026-11-14');
    expect(date).toHaveAttribute('min', '2026-11-01');
    expect(date).toHaveAttribute('max', '2026-11-14');
    expect(within(dialog).getByText('Paiement enregistré avec 3 j de retard')).toBeInTheDocument();
    fireEvent.change(date, { target: { value: '2026-11-12' } });
    fireEvent.change(within(dialog).getByLabelText('Référence du paiement (facultatif)'), { target: { value: 'CHQ-77' } });
    fireEvent.click(within(dialog).getByLabelText('Je confirme le règlement effectif à l’assuré'));
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({ pathname: '/api/v1/payments/11111111-1111-4111-8111-111111111111/paid', body: { paidOn: '2026-11-12', reference: 'CHQ-77' } });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('erreur serveur (déjà payé par un autre utilisateur) affichée dans la modale', async () => {
    mockFetchRequests(({ method, pathname }) => {
      if (pathname === '/api/v1/me') return { body: ME_AGENCE };
      if (pathname === '/api/v1/payments') return { body: list(ROWS) };
      if (method === 'POST') return { status: 409, body: { code: 'PAIEMENT_DEJA_ENREGISTRE', message: 'Le paiement de ce dossier vient d’être enregistré par un autre utilisateur.' } };
      return undefined;
    });
    renderWithProviders(<PaiementsPage />);
    await waitFor(() => expect(screen.getByText('ECN-SAA-0001')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Marquer payé ECN-SAA-0001/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByLabelText('Je confirme le règlement effectif à l’assuré'));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmer le paiement' }));
    expect(await within(dialog).findByText(/vient d’être enregistré par un autre utilisateur/)).toBeInTheDocument();
  });

  it('rôle de place : consultation seule, colonne Assureur, aucun bouton d’action', async () => {
    mockFetchRequests(({ pathname }) => {
      if (pathname === '/api/v1/me') return { body: ME_PLACE };
      if (pathname === '/api/v1/payments') return { body: list(ROWS.map((r) => ({ ...r, canRecord: false }))) };
      return undefined;
    });
    renderWithProviders(<PaiementsPage />);
    await waitFor(() => expect(screen.getByText('ECN-SAA-0001')).toBeInTheDocument());
    expect(screen.getByText('Assureur')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Marquer payé/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Annuler le paiement/ })).not.toBeInTheDocument();
  });

  it('retour client 29/11 : correspondant IDA, lecture de tous les paiements, ni « Marquer payé » ni annulation, colonne Action masquée', async () => {
    mockFetchRequests(({ pathname }) => {
      if (pathname === '/api/v1/me') return { body: ME_SAA };
      // Même si le serveur marquait encore la ligne enregistrable, l'écran ne propose rien au correspondant.
      if (pathname === '/api/v1/payments') return { body: list(ROWS) };
      return undefined;
    });
    renderWithProviders(<PaiementsPage />);
    await waitFor(() => expect(screen.getByText('ECN-SAA-0001')).toBeInTheDocument());
    expect(screen.getByText('ECN-SAA-0002')).toBeInTheDocument();
    expect(screen.getByText('ECN-SAA-0003')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Marquer payé/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Annuler le paiement/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Action' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/l’agence qui a déclaré le dossier/);
  });

  it('retour client 29/11 : l’agence garde « Marquer payé » et l’annulation', async () => {
    mockFetchRequests(({ pathname }) => {
      if (pathname === '/api/v1/me') return { body: ME_AGENCE };
      if (pathname === '/api/v1/payments') return { body: list(ROWS) };
      return undefined;
    });
    renderWithProviders(<PaiementsPage />);
    await waitFor(() => expect(screen.getByText('ECN-SAA-0001')).toBeInTheDocument());
    expect(screen.getByRole('columnheader', { name: 'Action' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Marquer payé ECN-SAA-0001/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Annuler le paiement ECN-SAA-0003/ })).toBeInTheDocument();
  });
});
