import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockFetchRouter, renderWithProviders } from '@/test/render';
import { AgencyView, CompanyListItem, MeResponse, SettlementMonthly } from '@/lib/types';
import MonthlyPage from './page';

// Téléchargement des bordereaux : espion sur l'enregistrement du fichier.
const saveBlobMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/save-blob', () => ({ saveBlob: saveBlobMock }));

/**
 * Carte « Bordereaux » de la synthèse mensuelle (client 10/12) :
 *  - synthèse mensuelle agence et recours inter-agences : pour une agence (compte « Agence » : la sienne ; compte
 *    « Compagnie » et place : l'agence choisie dans l'en-tête) ;
 *  - recours inter-compagnies : totaux par compagnie partenaire ; toutes les agences de la compagnie, ou l'agence
 *    choisie ; la place doit choisir une compagnie ;
 *  - place sans compagnie choisie : la synthèse mensuelle de toutes les compagnies.
 */

const COMPANIES: CompanyListItem[] = [
  { id: 'co-cash', code: 'CASH', name: 'CASH', kind: 'PRIVEE', status: 'ACTIF' } as unknown as CompanyListItem,
  { id: 'co-saa', code: 'SAA', name: 'SAA', kind: 'PUBLIQUE', status: 'ACTIF' } as unknown as CompanyListItem,
];
const AGENCIES: AgencyView[] = [{ id: 'a1', companyId: 'co-cash', code: 'AG-31-01', name: 'CASH Oran', type: 'AGENCE', status: 'ACTIF' } as unknown as AgencyView];

const ORAN: MeResponse = { user: { id: 'u-oran', name: 'Agent Oran', email: 'o@cash.dz' }, role: 'AGENCE', privileges: ['synth'], company: 'CASH', agency: 'AG-31-01' };
const CASH: MeResponse = { user: { id: 'u-cash', name: 'Corr CASH', email: 'c@cash.dz' }, role: 'CORRESPONDANT_IDA', privileges: ['synth'], company: 'CASH' };
const OPERATEUR: MeResponse = { user: { id: 'u-op', name: 'Op.', email: 'op@uar.dz' }, role: 'OPERATEUR_PLACE', privileges: ['synth'] };

function mockApi(me: MeResponse) {
  const pdfs: URL[] = [];
  mockFetchRouter((pathname, url) => {
    if (pathname === '/api/v1/me') return me;
    if (pathname === '/api/v1/referential/companies') return { page: 1, total: COMPANIES.length, items: COMPANIES };
    if (pathname === '/api/v1/referential/agencies') {
      const companyId = url.searchParams.get('companyId');
      const items = AGENCIES.filter((a) => !companyId || a.companyId === companyId);
      return { page: 1, total: items.length, items };
    }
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

/** Modèle 16/12 : bouton rond « Télécharger <titre> » ; l'état (« PDF · prêt », raison d'indisponibilité) sur la ligne. */
async function doc(title: string, status: string): Promise<HTMLElement> {
  const button = await screen.findByRole('button', { name: `Télécharger ${title}` });
  await waitFor(() => expect(within(button.closest('li') as HTMLElement).getByText(`PDF · ${status}`)).toBeInTheDocument());
  return button;
}

async function pick(select: 'Compagnie' | 'Agence', option: RegExp) {
  const button = screen.getByRole('button', { name: select });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  fireEvent.mouseDown(await screen.findByRole('option', { name: option }));
}

describe('Synthèse mensuelle, carte « Bordereaux »', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-15T10:00:00Z') });
    saveBlobMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('compte « Agence » : les trois bordereaux prêts, pour son agence', async () => {
    const pdfs = mockApi(ORAN);
    renderWithProviders(<MonthlyPage />);

    const synth = await doc('Synthèse mensuelle agence', 'prêt');
    const interAgency = await doc('Recours inter-agences', 'prêt');
    const interCompany = await doc('Recours inter-compagnies', 'prêt');
    expect(interAgency).toHaveAttribute('title', expect.stringContaining('émis et reçus'));

    fireEvent.click(synth);
    await waitFor(() => expect(saveBlobMock).toHaveBeenCalledWith(expect.anything(), 'Annexe-7-agence-2026-10-CASH-AG-31-01.pdf'));
    fireEvent.click(interAgency);
    await waitFor(() => expect(saveBlobMock).toHaveBeenCalledWith(expect.anything(), 'Annexe-6-2026-10-CASH-AG-31-01.pdf'));
    fireEvent.click(interCompany);
    await waitFor(() => expect(saveBlobMock).toHaveBeenCalledWith(expect.anything(), 'Annexe-8-2026-10-CASH-AG-31-01.pdf'));

    expect(pdfs.map((u) => u.pathname)).toEqual([
      '/api/v1/settlement/monthly/2026-10/annexe7-agence/pdf',
      '/api/v1/settlement/monthly/2026-10/annexe6/pdf',
      '/api/v1/settlement/monthly/2026-10/annexe8-totals/pdf',
    ]);
    expect(pdfs[1].searchParams.get('companyA')).toBe('CASH');
    expect(pdfs[1].searchParams.get('agency')).toBe('AG-31-01');
    expect(pdfs[1].searchParams.has('companyB')).toBe(false);
    expect(pdfs[2].searchParams.get('company')).toBe('CASH');
    expect(pdfs[2].searchParams.get('agency')).toBe('AG-31-01');
  });

  it('compte « Compagnie » : inter-compagnies pour toutes ses agences ; synthèse et inter-agences après le choix d’une agence', async () => {
    const pdfs = mockApi(CASH);
    renderWithProviders(<MonthlyPage />);

    expect(await doc('Synthèse mensuelle agence', 'choisissez une agence')).toBeDisabled();
    expect(await doc('Recours inter-agences', 'choisissez une agence')).toBeDisabled();
    fireEvent.click(await doc('Recours inter-compagnies', 'prêt'));
    await waitFor(() => expect(saveBlobMock).toHaveBeenCalledWith(expect.anything(), 'Annexe-8-2026-10-CASH.pdf'));
    expect(pdfs[0].pathname).toBe('/api/v1/settlement/monthly/2026-10/annexe8-totals/pdf');
    expect(pdfs[0].searchParams.get('company')).toBe('CASH');
    expect(pdfs[0].searchParams.has('agency')).toBe(false);

    await pick('Agence', /AG-31-01/);
    fireEvent.click(await doc('Recours inter-agences', 'prêt'));
    await waitFor(() => expect(pdfs).toHaveLength(2));
    expect(pdfs[1].searchParams.get('companyA')).toBe('CASH');
    expect(pdfs[1].searchParams.get('agency')).toBe('AG-31-01');
    fireEvent.click(await doc('Synthèse mensuelle agence', 'prêt'));
    await waitFor(() => expect(pdfs).toHaveLength(3));
    expect(pdfs[2].pathname).toBe('/api/v1/settlement/monthly/2026-10/annexe7-agence/pdf');
    expect(pdfs[2].searchParams.get('company')).toBe('CASH');
    expect(pdfs[2].searchParams.get('agency')).toBe('AG-31-01');
  });

  it('place : synthèse de toutes les compagnies sans choix ; les autres bordereaux demandent une compagnie, puis une agence', async () => {
    const pdfs = mockApi(OPERATEUR);
    renderWithProviders(<MonthlyPage />);

    const synth = await doc('Synthèse mensuelle agence', 'prêt');
    expect(synth).toHaveAttribute('title', expect.stringContaining('toutes les compagnies'));
    expect(await doc('Recours inter-agences', 'choisissez une compagnie')).toBeDisabled();
    expect(await doc('Recours inter-compagnies', 'choisissez une compagnie')).toBeDisabled();
    fireEvent.click(synth);
    await waitFor(() => expect(saveBlobMock).toHaveBeenCalledWith(expect.anything(), 'Annexe-7-2026-10.pdf'));
    expect(pdfs[0].pathname).toBe('/api/v1/settlement/monthly/2026-10/annexe7/pdf');

    await pick('Compagnie', /CASH/);
    expect(await doc('Synthèse mensuelle agence', 'choisissez une agence')).toBeDisabled();
    expect(await doc('Recours inter-agences', 'choisissez une agence')).toBeDisabled();
    expect(await doc('Recours inter-compagnies', 'prêt')).toBeEnabled();
    await pick('Agence', /AG-31-01/);
    expect(await doc('Recours inter-agences', 'prêt')).toBeEnabled();
    expect(await doc('Synthèse mensuelle agence', 'prêt')).toBeEnabled();
  });
});
