import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommissionCase, MeResponse, Sanction } from '@/lib/types';
import { FetchRequest, mockFetchRequests, renderWithProviders } from '@/test/render';
import { CommissionCaseDetail } from '@/components/commission/CommissionCaseDetail';

/**
 * SEC-32 — écran 7 : PV signé par un autre membre que
 * l'auteur du prononcé (référence générée par le serveur), codes 409 traduits.
 * (Retour client 2026-11-12 : l'onglet « Sanctions » et son contreseing sont retirés de l'écran.)
 */

const MEMBRE: MeResponse = { user: { id: 'u-m2', name: 'Membre 2', email: 'm2@uar.dz' }, role: 'MEMBRE_COMMISSION', privileges: ['sanction', 'penaltyOrder', 'pvSign', 'decide'] };

function kase(overrides: Partial<CommissionCase> = {}): CommissionCase {
  return {
    id: 'cc-1',
    reference: 'CSC-2026-011',
    recoursId: 'r-1',
    claimId: 'c-1',
    companyA: 'CAAT',
    companyB: 'SAA',
    amount: 300_000,
    motif: 'Désaccord',
    status: 'PRONONCE',
    scheduledAt: '2026-10-20T08:00:00.000Z',
    createdAt: '2026-10-01T08:00:00.000Z',
    daysOpen: 0,
    overdue: false,
    ...overrides,
  };
}

const PENDING: Sanction = {
  id: 'san-1',
  commissionCaseId: 'cc-1',
  companyCode: 'SAA',
  type: 'PENALITE_FINANCIERE',
  amount: 25_000,
  reason: 'Retard de réponse',
  orderedAt: '2026-10-18T08:00:00.000Z',
  orderedBy: 'Membre 1',
  status: 'A_CONTRESIGNER',
};
const DONE: Sanction = { ...PENDING, id: 'san-2', reason: 'Avertissement', type: 'AVERTISSEMENT', amount: undefined, status: 'PRONONCEE', countersignedBy: 'Membre 3' };

function mockApi(me: MeResponse, cases: CommissionCase[], handlers: { countersign?: () => { status?: number; body: unknown }; pvSign?: () => { status?: number; body: unknown } } = {}) {
  const requests: FetchRequest[] = [];
  mockFetchRequests((req) => {
    requests.push(req);
    if (req.method === 'POST' && req.pathname === '/api/v1/commission/sanctions/san-1/countersign') return handlers.countersign ? handlers.countersign() : { body: { ...PENDING, status: 'PRONONCEE' } };
    if (req.method === 'POST' && req.pathname.startsWith('/api/v1/commission/cases/') && req.pathname.endsWith('/pv-sign')) return handlers.pvSign ? handlers.pvSign() : { body: { ...cases[0], pv: { signedBy: 'Membre 2', signedAt: '2026-10-19T08:00:00.000Z', ref: 'PV-cc-1' } } };
    // Fiche d'une affaire (`/commission/[id]`, retour client 2026-11-08).
    const detail = /^\/api\/v1\/commission\/cases\/([^/]+)$/.exec(req.pathname);
    if (req.method === 'GET' && detail) return { body: cases.find((c) => c.id === detail[1]) };
    switch (req.pathname) {
      case '/api/v1/me':
        return { body: me };
      case '/api/v1/commission/summary':
        return { body: { pendingCount: 0, overdue15dCount: 0, recoursFondesCount: 0, oppositionsFondeesCount: 0 } };
      case '/api/v1/commission/cases':
        return { body: { page: 1, total: cases.length, items: cases } };
      case '/api/v1/commission/sanctions':
        return { body: { page: 1, total: 2, items: [PENDING, DONE] } };
      case '/api/v1/documents':
        return { body: [] };
      default:
        return undefined;
    }
  });
  return requests;
}

describe('Écran 7 — PV de la Commission (SEC-32 ; client 06/12 : signé au prononcé, plus de quatre yeux)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('PV : aucun bouton avant le prononcé ; affaire antérieure au PV non signé : signature sans `ref`, 409 PV_DEJA_SIGNE traduit', async () => {
    const requests = mockApi(MEMBRE, [kase({ status: 'EN_DELIBERE' }), kase({ id: 'cc-2', recoursId: 'r-2' })], {
      pvSign: () => ({ status: 409, body: { code: 'PV_DEJA_SIGNE', message: 'x' } }),
    });
    // Fiche d'une affaire sur sa propre page (retour client 2026-11-08).
    const first = renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    const user = userEvent.setup();

    expect(await screen.findByText(/Le PV est signé automatiquement au prononcé de la décision/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Signer le PV' })).not.toBeInTheDocument();
    // Retour client 2026-11-11 : plus de formulaire de pénalité (la commission ne sanctionne pas).
    expect(screen.queryByRole('button', { name: 'Prononcer' })).not.toBeInTheDocument();
    first.unmount();

    renderWithProviders(<CommissionCaseDetail id="cc-2" />);
    expect(await screen.findByText(/signez son PV pour clore le recours/)).toBeInTheDocument();
    expect(screen.queryByText(/autre membre que l’auteur du prononcé/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Signer le PV' }));
    expect(await screen.findByText(/déjà signé/)).toBeInTheDocument();
    expect(requests.find((r) => r.method === 'POST' && r.pathname.endsWith('/pv-sign'))?.body).toEqual({});
  });
});
