import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetchRouter, renderWithProviders } from '@/test/render';
import { MeResponse, SettlementMonthly, SettlementMonthlyAnnexe7, SettlementMonthlySummary } from '@/lib/types';
import MonthlyPage from './page';

// Retour client 01/12 : téléchargement des bordereaux, espion sur l'enregistrement du fichier.
const saveBlobMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/save-blob', () => ({ saveBlob: saveBlobMock }));

/**
 * Retour client 01/12 — onglet « Bordereaux » du cycle mensuel :
 *  - compte « Agence » : « Recours inter-agences (PDF) » (Annexe 6) sans compagnie partenaire à choisir ; l'appel ne
 *    porte que `companyA` (le serveur rend alors tous les recours réglés du mois de l'agence, émis et reçus) ;
 *  - compte « Compagnie » : inchangé, sauf l'Annexe 8 (inter-compagnies) désactivée quand le partenaire choisi est
 *    sa propre compagnie (recours inter-agences).
 */

const SUMMARY: SettlementMonthlySummary = { period: '2026-10', settledCount: 4, totalAmount: 400_000, excludedOppositionCount: 0, insertionDeadline: '2026-11-05' };
const ANNEXE7: SettlementMonthlyAnnexe7 = {
  period: '2026-10',
  pairs: [
    { from: 'CASH', to: 'SAA', count: 3, totalAmount: 311_550 },
    { from: 'CASH', to: 'CASH', count: 1, totalAmount: 88_450 },
  ],
};

const ORAN: MeResponse = { user: { id: 'u-oran', name: 'Agent Oran', email: 'o@cash.dz' }, role: 'AGENCE', privileges: ['synth'], company: 'CASH', agency: 'AG-31-01' };
const CASH: MeResponse = { user: { id: 'u-cash', name: 'Corr CASH', email: 'c@cash.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['synth'], company: 'CASH' };

function mockApi(me: MeResponse) {
  const pdfs: URL[] = [];
  mockFetchRouter((pathname, url) => {
    if (pathname === '/api/v1/me') return me;
    if (/^\/api\/v1\/settlement\/monthly\/[\d-]+\/summary$/.test(pathname)) return SUMMARY;
    if (/^\/api\/v1\/settlement\/monthly\/[\d-]+\/annexe7$/.test(pathname)) return ANNEXE7;
    if (/\/pdf$/.test(pathname)) {
      pdfs.push(url);
      return { pdf: true };
    }
    if (/^\/api\/v1\/settlement\/monthly\/[\d-]+$/.test(pathname)) return { period: '2026-10', companies: [] } as SettlementMonthly;
    if (pathname === '/api/v1/recours') return { page: 1, total: 0, items: [] };
    return undefined;
  });
  return pdfs;
}

describe('Cycle mensuel, onglet « Bordereaux » (retour client 01/12)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-15T10:00:00Z') });
    saveBlobMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('compte « Agence » : Annexe 6 active sans compagnie partenaire, appel sans `companyB`', async () => {
    const pdfs = mockApi(ORAN);
    renderWithProviders(<MonthlyPage />);
    const annexe6 = await screen.findByRole('button', { name: /Recours inter-agences/ });
    expect(screen.queryByLabelText('Compagnie partenaire')).not.toBeInTheDocument();
    expect(screen.queryByText(/Aucun recours réglé ce mois-ci avec une autre compagnie/)).not.toBeInTheDocument();
    expect(annexe6).toBeEnabled();
    expect(annexe6).toHaveAttribute('title', expect.stringContaining('émis et reçus'));

    fireEvent.click(annexe6);
    await waitFor(() => expect(saveBlobMock).toHaveBeenCalledWith(expect.anything(), 'Annexe-6-2026-10-CASH.pdf'));
    expect(pdfs).toHaveLength(1);
    expect(pdfs[0].pathname).toBe('/api/v1/settlement/monthly/2026-10/annexe6/pdf');
    expect(pdfs[0].searchParams.get('companyA')).toBe('CASH');
    expect(pdfs[0].searchParams.has('companyB')).toBe(false);
  });

  it('compte « Compagnie » : partenaire requis pour l’Annexe 6 ; Annexe 8 désactivée si le partenaire est sa propre compagnie', async () => {
    const pdfs = mockApi(CASH);
    renderWithProviders(<MonthlyPage />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Bordereaux' }));
    const annexe6 = screen.getByRole('button', { name: /Recours inter-agences/ });
    const annexe8 = screen.getByRole('button', { name: /Recours inter-compagnies/ });
    expect(annexe6).toBeDisabled();
    expect(annexe8).toBeDisabled();

    const partner = screen.getByLabelText('Compagnie partenaire');
    await screen.findByRole('option', { name: 'SAA' });
    fireEvent.change(partner, { target: { value: 'CASH' } });
    expect(annexe6).toBeEnabled();
    expect(annexe8).toBeDisabled();
    expect(annexe8).toHaveAttribute('title', expect.stringContaining('entre vos propres agences'));

    fireEvent.change(partner, { target: { value: 'SAA' } });
    expect(annexe8).toBeEnabled();
    fireEvent.click(annexe6);
    await waitFor(() => expect(pdfs).toHaveLength(1));
    expect(pdfs[0].searchParams.get('companyA')).toBe('CASH');
    expect(pdfs[0].searchParams.get('companyB')).toBe('SAA');
    await waitFor(() => expect(saveBlobMock).toHaveBeenCalledWith(expect.anything(), 'Annexe-6-2026-10-CASH-SAA.pdf'));
  });
});
