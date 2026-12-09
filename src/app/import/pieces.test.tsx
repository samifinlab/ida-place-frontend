import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClaimImportReport, DocumentView, MeResponse } from '@/lib/types';
import { mockFetchRequests, renderWithProviders } from '@/test/render';
import ImportPage from './page';

/**
 * Client 06/12 — « Aperçu des lignes » : le bouton de la colonne « Pièces de preuve » est une pilule de
 * ligne (plus un bouton brut du navigateur) : en pointillés « + Ajouter des pièces » sans pièce, pleine
 * « 1 pièce » / « 2 pièces » sinon ; il ouvre toujours le panneau des pièces du dossier importé.
 */

const CORRESPONDANT: MeResponse = {
  user: { id: 'u-corr', name: 'Correspondant', email: 'c@caat.dz' },
  role: 'CORRESPONDANT_IDA',
  privileges: ['import', 'insert'],
  company: 'CAAT',
};

const REPORT: ClaimImportReport = {
  fileName: 'lot.csv',
  importedAt: '2026-12-06T08:00:00.000Z',
  totalRows: 3,
  eligibleCount: 3,
  ineligibleCount: 0,
  rejectedCount: 0,
  company: 'CAAT',
  rows: [
    { rowNumber: 1, verdict: 'ELIGIBLE_IDA', reasons: [], data: {}, claimId: '11111111-1111-4111-8111-111111111111' },
    { rowNumber: 2, verdict: 'ELIGIBLE_IDA', reasons: [], data: {}, claimId: '22222222-2222-4222-8222-222222222222' },
    { rowNumber: 3, verdict: 'ELIGIBLE_IDA', reasons: [], data: {}, claimId: '33333333-3333-4333-8333-333333333333' },
  ],
  warnings: [],
};

const doc = (id: string): DocumentView => ({
  id,
  filename: `${id}.pdf`,
  contentType: 'application/pdf',
  sizeBytes: 1024,
  uploadedBy: 'c@caat.dz',
  uploadedAt: '2026-12-06T08:00:00.000Z',
  url: `/api/v1/documents/${id}/download`,
  category: 'PV_EXPERTISE',
});

const DOCS: Record<string, DocumentView[]> = {
  '11111111-1111-4111-8111-111111111111': [],
  '22222222-2222-4222-8222-222222222222': [doc('d1')],
  '33333333-3333-4333-8333-333333333333': [doc('d2'), doc('d3')],
};

function mockApi() {
  return mockFetchRequests((req) => {
    if (req.pathname === '/api/v1/me') return { body: CORRESPONDANT };
    if (req.pathname === '/api/v1/claims/import/columns/v2') return { body: [] };
    if (req.method === 'POST' && req.pathname === '/api/v1/claims/import') return { body: REPORT };
    if (req.pathname === '/api/v1/documents') return { body: DOCS[req.url.searchParams.get('claimId') ?? ''] ?? [] };
    return undefined;
  });
}

describe('Import — bouton « Pièces de preuve » des lignes importées (client 06/12)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('pilule en pointillés sans pièce, pilule pleine avec le nombre de pièces sinon ; ouvre le panneau des pièces', async () => {
    mockApi();
    const { container } = renderWithProviders(<ImportPage />);
    const user = userEvent.setup();

    await screen.findByText('Import au nom de votre compagnie :');
    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement, new File(['x'], 'lot.csv', { type: 'text/csv' }));

    const empty = await screen.findByRole('button', { name: 'Ajouter des pièces' });
    expect(empty).toHaveClass('im-evidence-btn', 'is-empty');
    expect(empty.querySelector('svg.lucide-plus')).not.toBeNull();

    const one = await screen.findByRole('button', { name: '1 pièce' });
    expect(one).toHaveClass('im-evidence-btn');
    expect(one).not.toHaveClass('is-empty');
    expect(one.querySelector('svg.lucide-paperclip')).not.toBeNull();
    const two = await screen.findByRole('button', { name: '2 pièces' });
    expect(two).not.toHaveClass('is-empty');
    // Plus de bouton brut « Pièces jointes » (ancienne classe `im-link`).
    expect(container.querySelector('.im-preview .im-link')).toBeNull();

    await user.click(two);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Pièces de preuve du dossier')).toBeInTheDocument();
  });
});
