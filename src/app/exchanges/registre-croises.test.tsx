import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetchRouter, renderWithProviders } from '@/test/render';
import { MeResponse, RecoursItem } from '@/lib/types';
import ExchangesPage from './page';

const ME: MeResponse = {
  user: { id: 'agence-caat', name: 'Agence 1604 (CAAT)', email: 'agence@caat.test' },
  role: 'AGENCE',
  privileges: ['exchange'],
  company: 'CAAT',
};

function item(overrides: Partial<RecoursItem>): RecoursItem {
  return {
    id: 'r-1',
    reference: 'REC-2026-00041',
    claimId: 'c-1',
    from: 'CAAT',
    to: 'CASH',
    state: 'EN_ATTENTE',
    requestSentAt: new Date().toISOString(),
    amount: 142_000,
    timer: { timerType: 'SILENCE_ART10', deadlineAt: new Date(Date.now() + 5 * 86_400_000).toISOString(), remainingDays: 5, expired: false },
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

/** Retour client 01/12, cas 50/50 : badge du registre sur les recours croisés. */
describe('Registre des recours : badge des recours croisés (retour client 01/12, cas 50/50)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('marque « 50 / 50 » un recours croisé à responsabilité partagée, « Croisé » sans répartition, rien sinon', async () => {
    const crossed = { id: 'r-x', reference: 'REC-2026-00042', from: 'CASH', to: 'CAAT', amount: 98_000, state: 'EN_ATTENTE' as const };
    const items = [
      item({ id: 'r-1', reference: 'REC-2026-00041', crossed, responsibilitySplit: { creditorPct: 50, debtorPct: 50 } }),
      item({ id: 'r-2', reference: 'REC-2026-00043', crossed: { ...crossed, id: 'r-y' }, responsibilitySplit: null }),
      item({ id: 'r-3', reference: 'REC-2026-00044', crossed: null, responsibilitySplit: { creditorPct: 25, debtorPct: 75 } }),
    ];
    mockFetchRouter((pathname) => {
      if (pathname === '/api/v1/me') return ME;
      if (pathname === '/api/v1/recours/counters') return { TOUS: items.length };
      if (pathname === '/api/v1/recours') return { page: 1, total: items.length, items };
      return undefined;
    });
    renderWithProviders(<ExchangesPage />);

    await waitFor(() => expect(screen.getByText('REC-2026-00044')).toBeInTheDocument());
    expect(screen.getByText('50 / 50')).toHaveAttribute('title', expect.stringContaining('Recours croisé'));
    expect(screen.getByText('Croisé')).toBeInTheDocument();
    expect(screen.queryByText('25 / 75')).not.toBeInTheDocument();
  });
});
