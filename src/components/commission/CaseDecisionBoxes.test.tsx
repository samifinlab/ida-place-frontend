import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommissionSeizure } from '@/app/exchanges/CommissionSeizure';
import { CommissionCase, MeResponse, RecoursItem } from '@/lib/types';
import { FetchRequest, mockFetchRequests, renderWithProviders } from '@/test/render';
import { DecisionBox } from './CaseDecisionBoxes';

/**
 * Commission (Art. 24) : saisine depuis le recours, délibéré, prononcé et
 * proposition de sanction — chaque bouton n'appelle que la route réelle,
 * avec le corps attendu par le DTO back.
 */

const OPERATEUR: MeResponse = { user: { id: 'u-op', name: 'Opérateur', email: 'op@finlab.dz' }, role: 'OPERATEUR_PLACE', privileges: ['decide', 'sanction', 'exchange'] };
const CORRESPONDANT: MeResponse = { user: { id: 'u-cash', name: 'Correspondant CASH', email: 'c@cash.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['exchange'], company: 'CASH' };

const CASE: CommissionCase = {
  id: 'case-1',
  reference: 'CSC-2026-013',
  recoursId: 'r-1',
  recoursReference: 'REC-2026-00075',
  claimId: 'clm-1',
  companyA: 'CASH',
  companyB: 'CAAR',
  amount: 187_500,
  motif: 'Litige sur la garantie',
  status: 'A_INSTRUIRE',
  scheduledAt: '2026-11-05T09:00:00.000Z',
  createdAt: '2026-10-22T08:00:00.000Z',
  daysOpen: 4,
  overdue: false,
};

const RECOURS: RecoursItem = {
  id: 'r-1',
  reference: 'REC-2026-00075',
  claimId: 'clm-1',
  from: 'CASH',
  to: 'CAAR',
  state: 'COMMISSION',
  requestSentAt: '2026-10-22T07:49:00.000Z',
  amount: 187_500,
  createdAt: '2026-10-22T07:49:00.000Z',
  timer: { timerType: 'AUCUN', remainingDays: 0, expired: false },
};

function mockApi(me: MeResponse, cases: CommissionCase[] = []) {
  const writes: FetchRequest[] = [];
  mockFetchRequests((req) => {
    if (req.method === 'POST') {
      writes.push(req);
      if (req.pathname.endsWith('/deliberate')) return { body: { ...CASE, status: 'EN_DELIBERE' } };
      if (req.pathname.endsWith('/decide')) return { body: { ...CASE, status: 'PRONONCE', decision: { outcome: 'RECOURS_FONDE' } } };
      if (req.pathname.endsWith('/sanction')) return { body: { id: 's-1', companyCode: 'CAAR', type: 'AVERTISSEMENT', reason: 'x', orderedAt: '', orderedBy: 'Opérateur', status: 'A_CONTRESIGNER' } };
      return { body: CASE };
    }
    if (req.pathname === '/api/v1/me') return { body: me };
    if (req.pathname === '/api/v1/commission/cases') return { body: { page: 1, total: cases.length, items: cases } };
    return undefined;
  });
  return writes;
}

describe('Saisine de la Commission depuis le recours', () => {
  afterEach(() => vi.unstubAllGlobals());

  // Retour client 2026-11-11 : la transmission ouvre le dossier de commission côté serveur — plus de
  // formulaire de saisine sur la fiche du recours, jamais d'appel d'écriture depuis cet écran.
  it('dossier pas encore visible : message d’ouverture en cours, aucun formulaire ni écriture', async () => {
    const writes = mockApi(CORRESPONDANT);
    renderWithProviders(<CommissionSeizure recours={RECOURS} />);

    expect(await screen.findByText(/ouverture du dossier de commission en cours/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Saisir la Commission' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Motif de la saisine')).not.toBeInTheDocument();
    expect(writes).toHaveLength(0);
  });

  it('dossier déjà ouvert : affiche sa référence, sans formulaire', async () => {
    mockApi(CORRESPONDANT, [CASE]);
    renderWithProviders(<CommissionSeizure recours={RECOURS} />);
    expect(await screen.findByText('CSC-2026-013')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Saisir la Commission' })).not.toBeInTheDocument();
    // Retour client 2026-11-10 : le lien ouvre la fiche de CE dossier, pas la liste de la Commission.
    expect(screen.getByRole('link', { name: 'Ouvrir le dossier de commission' })).toHaveAttribute('href', '/commission/case-1');
  });
});

describe('Délibéré et décision', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('A_INSTRUIRE : « Mettre en délibéré » appelle /deliberate', async () => {
    const writes = mockApi(OPERATEUR);
    const onUpdated = vi.fn();
    renderWithProviders(<DecisionBox commissionCase={CASE} onUpdated={onUpdated} />);
    const user = userEvent.setup();

    const btn = await screen.findByRole('button', { name: 'Mettre en délibéré' });
    await waitFor(() => expect(btn).toBeEnabled());
    await user.click(btn);
    await waitFor(() => expect(writes.map((w) => w.pathname)).toEqual(['/api/v1/commission/cases/case-1/deliberate']));
    await waitFor(() => expect(onUpdated).toHaveBeenCalledWith(expect.objectContaining({ status: 'EN_DELIBERE' })));
  });

  it('client 06/12 : exactement trois issues (Recours rejeté, Recours accepté, Classement sans suite)', async () => {
    mockApi(OPERATEUR);
    renderWithProviders(<DecisionBox commissionCase={{ ...CASE, status: 'EN_DELIBERE' }} onUpdated={vi.fn()} />);
    await screen.findByRole('radio', { name: 'Recours rejeté' });
    expect(screen.getAllByRole('radio').map((r) => r.getAttribute('value'))).toEqual(['RECOURS_FONDE', 'MONTANT_REVISE', 'CLASSE_SANS_SUITE']);
    expect(screen.getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual(['Recours rejeté', 'Recours accepté', 'Classement sans suite']);
  });

  it('client 06/12 — « Recours accepté » : montant à payer requis, au plus le montant réclamé, envoyé avec la décision', async () => {
    const writes = mockApi(OPERATEUR);
    renderWithProviders(<DecisionBox commissionCase={{ ...CASE, status: 'EN_DELIBERE' }} onUpdated={vi.fn()} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('radio', { name: 'Recours accepté' }));
    await user.type(screen.getByLabelText(/Motivation \(obligatoire/), 'Part de responsabilité revue');
    const submit = screen.getByRole('button', { name: 'Prononcer la décision' });
    expect(submit).toBeDisabled();
    const amount = screen.getByLabelText('Montant à payer (DA)');
    await user.type(amount, '200000');
    expect(amount).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Saisissez un montant positif, au plus le montant réclamé.')).toBeInTheDocument();
    expect(submit).toBeDisabled();
    await user.clear(amount);
    await user.type(amount, '90000,50');
    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].pathname).toBe('/api/v1/commission/cases/case-1/decide');
    expect(writes[0].body).toEqual({ outcome: 'MONTANT_REVISE', motif: 'Part de responsabilité revue', amount: 90000.5 });
  });

  it('décision « Recours accepté » rendue : montant fixé par la Commission affiché', async () => {
    mockApi(CORRESPONDANT);
    renderWithProviders(<DecisionBox commissionCase={{ ...CASE, status: 'PRONONCE', decision: { outcome: 'MONTANT_REVISE', motif: 'Partage', amount: 90_000 } }} onUpdated={vi.fn()} />);
    expect(await screen.findByText('Recours accepté')).toBeInTheDocument();
    expect(screen.getByText(/Montant à payer fixé par la Commission/)).toBeInTheDocument();
    expect(screen.getByText(/90.000 DA/)).toBeInTheDocument();
  });

  it('EN_DELIBERE : la décision exige un sens, puis envoie `{outcome, motif}`', async () => {
    const writes = mockApi(OPERATEUR);
    renderWithProviders(<DecisionBox commissionCase={{ ...CASE, status: 'EN_DELIBERE' }} onUpdated={vi.fn()} />);
    const user = userEvent.setup();

    const submit = await screen.findByRole('button', { name: 'Prononcer la décision' });
    expect(submit).toBeDisabled();
    // Client 06/12 : « Recours rejeté » = montant réclamé dû (valeur RECOURS_FONDE), sans montant saisi.
    await user.click(await screen.findByRole('radio', { name: 'Recours rejeté' }));
    await user.type(screen.getByLabelText(/Motivation \(obligatoire/), 'Garantie établie');
    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].pathname).toBe('/api/v1/commission/cases/case-1/decide');
    expect(writes[0].body).toEqual({ outcome: 'RECOURS_FONDE', motif: 'Garantie établie' });
  });

  // Retour client 2026-11-08 : sans le privilège, le bloc n'est plus affiché puis bloqué — il est masqué,
  // seule une décision déjà rendue reste visible.
  it('profil compagnie : actions masquées (pas de bouton désactivé ni de message de privilège)', async () => {
    mockApi(CORRESPONDANT);
    renderWithProviders(<DecisionBox commissionCase={CASE} onUpdated={vi.fn()} />);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Mettre en délibéré' })).not.toBeInTheDocument());
    expect(screen.queryByText(/privilège requis/)).not.toBeInTheDocument();
  });

  it('profil compagnie : une décision déjà rendue reste affichée', async () => {
    mockApi(CORRESPONDANT);
    renderWithProviders(<DecisionBox commissionCase={{ ...CASE, status: 'PRONONCE', decision: { outcome: 'RECOURS_FONDE', motif: 'Pièces probantes', decidedAt: '2026-10-22T08:00:00.000Z', decidedBy: 'Membre' } as never }} onUpdated={vi.fn()} />);
    expect(await screen.findByText(/Pièces probantes/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mettre en délibéré' })).not.toBeInTheDocument();
  });
});

// Retour client 2026-11-11 : motivation obligatoire, classement sans suite fusionné dans le délibéré,
// et plus aucune pénalité ni sanction (la commission ne fait qu'examiner et décider — convention IDA).
describe('Délibéré — motivation obligatoire et classement sans suite fusionné', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sans motivation, la décision ne peut pas être prononcée', async () => {
    mockApi(OPERATEUR);
    renderWithProviders(<DecisionBox commissionCase={{ ...CASE, status: 'EN_DELIBERE' }} onUpdated={vi.fn()} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('radio', { name: 'Recours rejeté' }));
    expect(screen.getByRole('button', { name: 'Prononcer la décision' })).toBeDisabled();
    expect(screen.getByLabelText(/Motivation \(obligatoire/)).toBeRequired();
  });

  it('issue « Classement sans suite » : classe en un seul acte (client 06/12) avec sa motivation', async () => {
    const writes = mockApi(OPERATEUR);
    renderWithProviders(<DecisionBox commissionCase={{ ...CASE, status: 'EN_DELIBERE' }} onUpdated={vi.fn()} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('radio', { name: 'Classement sans suite' }));
    await user.type(screen.getByLabelText(/Motivation \(obligatoire/), 'Recours en double emploi avec REC-2026-00012');
    expect(screen.getByText(/le classement est validé dès cet acte et le recours est annulé/)).toBeInTheDocument();
    const submit = screen.getByRole('button', { name: 'Classer sans suite' });
    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);

    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0].pathname).toBe('/api/v1/commission/cases/case-1/classement');
    expect(writes[0].body).toEqual({ motif: 'Recours en double emploi avec REC-2026-00012' });
  });
});
