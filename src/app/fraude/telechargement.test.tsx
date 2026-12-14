import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockFetchRouter, renderWithProviders } from '@/test/render';
import { FraudAction, FraudCase, MeResponse, Paginated } from '@/lib/types';
import FraudePage from './page';

/**
 * Client 06/12 — écran « Anti-fraude » : bouton « Télécharger les cas suspects » (même bouton que les
 * autres téléchargements), période de détection Du / Au (filtres serveur `from`/`to`, tous les cas
 * correspondants relus page par page) et recherche par dossier dans la file (paramètre serveur `q`).
 */

const ME: MeResponse = {
  user: { id: 'dev-op', name: 'Opérateur Place (dev)', email: 'operateur@finlab.dz' },
  role: 'OPERATEUR_PLACE',
  privileges: [],
};

function fraudCase(i: number, overrides: Partial<FraudCase> = {}): FraudCase {
  return {
    id: `fc-${i}`,
    type: 'DOUBLON',
    score: 80,
    severity: 'MOYENNE',
    claimIds: [`c-${i}`],
    companiesInvolved: ['CAAT'],
    details: {},
    detectedAt: `2026-12-0${i}T10:00:00.000Z`,
    plateA: `0000${i}-116-16`,
    ...overrides,
  };
}

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });
}

/** API simulée : filtre `q` (id ou plaque) et `from`/`to` (jour de `detectedAt`), pagination serveur. */
function mockApi(cases: FraudCase[], calls: URL[] = []) {
  mockFetchRouter((pathname, url) => {
    if (pathname === '/api/v1/me') return ME;
    if (pathname === '/api/v1/fraud/cases') {
      calls.push(url);
      const q = url.searchParams.get('q')?.toLowerCase();
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      const found = cases.filter(
        (c) =>
          (!q || c.id.toLowerCase().includes(q) || (c.plateA ?? '').toLowerCase().includes(q)) &&
          (!from || c.detectedAt.slice(0, 10) >= from) &&
          (!to || c.detectedAt.slice(0, 10) <= to),
      );
      const page = Number(url.searchParams.get('page') ?? '1');
      const pageSize = Number(url.searchParams.get('pageSize') ?? '6');
      return { page, total: found.length, items: found.slice((page - 1) * pageSize, page * pageSize) } as Paginated<FraudCase>;
    }
    if (pathname === '/api/v1/fraud/actions') return { page: 1, total: 0, items: [] } as Paginated<FraudAction>;
    if (/^\/api\/v1\/fraud\/adherents\/.+\/signals$/.test(pathname)) return [];
    return undefined;
  });
}

function captureDownloads() {
  const files: { name: string; blob: Blob }[] = [];
  let pending: Blob | null = null;
  URL.createObjectURL = (b: Blob) => ((pending = b), 'blob:x');
  URL.revokeObjectURL = () => undefined;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    files.push({ name: this.download, blob: pending! });
  });
  return files;
}

describe('Anti-fraude — téléchargement et recherche (client 06/12)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('« Télécharger les cas suspects » : bouton standard (icône de téléchargement, plus de bouton « Cas suspects »), période Du / Au à sa gauche', async () => {
    mockApi([fraudCase(1)]);
    renderWithProviders(<FraudePage />);

    const button = await screen.findByRole('button', { name: 'Télécharger les cas suspects' });
    await waitFor(() => expect(button).not.toBeDisabled());
    expect(button).toHaveClass('fr-ghost');
    expect(button.querySelector('svg.lucide-download')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Cas suspects' })).not.toBeInTheDocument();

    const period = screen.getByRole('group', { name: 'Période de détection des cas à télécharger' });
    expect(within(period).getByLabelText('Du')).toHaveAttribute('type', 'date');
    expect(within(period).getByLabelText('Au')).toHaveAttribute('type', 'date');
    // Période placée avant (à gauche du) bouton, dans les actions de l'en-tête.
    const from = screen.getByLabelText('Du');
    fireEvent.change(from, { target: { value: '2026-12-02' } });
    fireEvent.click(screen.getByLabelText('Au'));
    const popup = within(screen.getByRole('dialog'));
    expect(popup.getByText('1')).toBeDisabled();
    fireEvent.click(popup.getByLabelText('Mois suivant'));
    fireEvent.click(popup.getByText('7'));
    expect(screen.getByLabelText('Au')).toHaveValue('2027-01-07');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(period.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('le CSV ne contient que les cas détectés sur la période (filtres serveur from/to, toutes les pages)', async () => {
    const cases = Array.from({ length: 8 }, (_, i) => fraudCase(i + 1));
    const calls: URL[] = [];
    mockApi(cases, calls);
    const files = captureDownloads();
    renderWithProviders(<FraudePage />);

    const button = await screen.findByRole('button', { name: 'Télécharger les cas suspects' });
    await waitFor(() => expect(button).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText('Du'), { target: { value: '2026-12-02' } });
    fireEvent.change(screen.getByLabelText('Au'), { target: { value: '2026-12-07' } });
    fireEvent.click(button);

    await waitFor(() => expect(files).toHaveLength(1));
    expect(files[0].name).toMatch(/^cas-suspects-\d{4}-\d{2}-\d{2}\.csv$/);
    const csv = await readBlob(files[0].blob);
    for (const id of ['fc-2', 'fc-3', 'fc-4', 'fc-5', 'fc-6', 'fc-7']) expect(csv).toContain(id);
    expect(csv).not.toContain('fc-1');
    expect(csv).not.toContain('fc-8');
    const exportCall = calls.find((u) => u.searchParams.get('from') === '2026-12-02');
    expect(exportCall?.searchParams.get('to')).toBe('2026-12-07');
  });

  it('sans période : tous les cas ; période inversée (Du > Au) : message et bouton désactivé', async () => {
    mockApi([fraudCase(1), fraudCase(2)]);
    const files = captureDownloads();
    renderWithProviders(<FraudePage />);

    const button = await screen.findByRole('button', { name: 'Télécharger les cas suspects' });
    await waitFor(() => expect(button).not.toBeDisabled());
    fireEvent.click(button);
    await waitFor(() => expect(files).toHaveLength(1));
    const csv = await readBlob(files[0].blob);
    expect(csv).toContain('fc-1');
    expect(csv).toContain('fc-2');

    fireEvent.change(screen.getByLabelText('Du'), { target: { value: '2026-12-05' } });
    fireEvent.change(screen.getByLabelText('Au'), { target: { value: '2026-12-01' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('la date « Du » doit précéder la date « Au »');
    expect(button).toBeDisabled();
  });

  it('période sans cas : aucun fichier, « Aucune donnée. » affiché', async () => {
    mockApi([fraudCase(1)]);
    const files = captureDownloads();
    renderWithProviders(<FraudePage />);

    const button = await screen.findByRole('button', { name: 'Télécharger les cas suspects' });
    await waitFor(() => expect(button).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText('Du'), { target: { value: '2027-01-01' } });
    fireEvent.click(button);
    expect(await screen.findByText('Aucune donnée.')).toBeInTheDocument();
    expect(files).toHaveLength(0);
  });

  it('recherche par dossier au-dessus de la file : paramètre serveur `q` (après la frappe), pagination recalculée', async () => {
    const cases = Array.from({ length: 8 }, (_, i) => fraudCase(i + 1));
    const calls: URL[] = [];
    mockApi(cases, calls);
    renderWithProviders(<FraudePage />);

    const queue = () => within(document.querySelector('.fr-queue') as HTMLElement);
    await waitFor(() => expect(queue().getByText('fc-1')).toBeInTheDocument());
    const search = queue().getByRole('searchbox', { name: 'Rechercher un dossier dans la file des cas suspects' });
    expect(search).toHaveAttribute('placeholder', 'Rechercher un dossier (réf. DOS-…, n° e-constat, plaque)');

    fireEvent.change(search, { target: { value: '00007-116' } });
    await waitFor(() => expect(queue().queryByText('fc-1')).not.toBeInTheDocument());
    await waitFor(() => expect(queue().getByText('fc-7')).toBeInTheDocument());
    expect(calls.some((u) => u.searchParams.get('q') === '00007-116' && u.searchParams.get('page') === '1' && u.searchParams.get('pageSize') === '10')).toBe(true);
  });
});
