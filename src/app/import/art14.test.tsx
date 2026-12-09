import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClaimColumnDef, ClaimImportReport, MeResponse } from '@/lib/types';
import { mockFetchRequests, renderWithProviders } from '@/test/render';
import ImportPage from './page';

/**
 * Écran 3 — modèle d'import v2 étendu (47 colonnes v1 + colonnes 48-53 du barème Art. 14) et
 * avertissements d'import, distincts des motifs d'inéligibilité (décision PO §5).
 *
 * Retour client (2026-11-04) : un seul modèle proposé au téléchargement désormais — l'ancien
 * modèle « v1 » (47 colonnes) et le lien « Dictionnaire des colonnes » ont été retirés de cet
 * écran. Le backend continue d'accepter les deux formats en entrée (`POST /claims/import`,
 * non testé ici — voir `company.test.tsx`/`page.test.tsx`).
 */

const ME: MeResponse = { user: { id: 'u-op', name: 'Opérateur', email: 'op@uar.dz' }, role: 'OPERATEUR_PLACE', privileges: ['import'] };

const V1: ClaimColumnDef[] = Array.from({ length: 47 }, (_, i) => ({ index: i + 1, key: `col${i + 1}`, label: `Colonne ${i + 1}`, group: 'IDENTIFICATION', type: 'string' }));
const V2: ClaimColumnDef[] = [
  ...V1,
  { index: 48, key: 'circonstancesA', label: 'Circonstances A (cases 1 à 17 séparées par |)', group: 'BAREME_ART14', type: 'circonstances' },
  { index: 49, key: 'circonstancesB', label: 'Circonstances B (cases 1 à 17 séparées par |)', group: 'BAREME_ART14', type: 'circonstances' },
  { index: 50, key: 'baremeVersion', label: 'Version du barème (libellé ou id)', group: 'BAREME_ART14', type: 'string' },
  { index: 51, key: 'baremeCode', label: 'Code barème Art. 14', group: 'BAREME_ART14', type: 'string' },
  { index: 52, key: 'vehicleCategoryA', label: 'Catégorie véhicule A', group: 'BAREME_ART14', type: 'string' },
  { index: 53, key: 'vehicleCategoryB', label: 'Catégorie véhicule B', group: 'BAREME_ART14', type: 'string' },
];

const COMPANIES = { page: 1, total: 2, items: [
  { id: '00000000-0000-4000-8000-000000000001', code: 'CAAT', name: 'CAAT', color: '#123456', kind: 'INSURER', status: 'ACTIF' },
  { id: '00000000-0000-4000-8000-000000000002', code: 'SAA', name: 'SAA', color: '#654321', kind: 'INSURER', status: 'ACTIF' },
] };

const REPORT: ClaimImportReport = {
  fileName: 'lot.csv',
  importedAt: '2026-10-19T08:00:00.000Z',
  totalRows: 2,
  eligibleCount: 1,
  ineligibleCount: 1,
  rejectedCount: 0,
  company: 'CAAT',
  rows: [
    { rowNumber: 1, verdict: 'ELIGIBLE_IDA', reasons: [], data: {} },
    { rowNumber: 2, verdict: 'HORS_IDA', reasons: ['Dommages corporels déclarés'], data: {} },
  ],
  warnings: [{ rowNumber: 1, column: 51, columnKey: 'baremeCode', code: 'BAREME_NON_PUBLIE', message: 'Barème non publié : code « Z9 » absent de toute version VALIDE_UAR — valeur ignorée.' }],
};

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });
}

/** Chemins effectivement requêtés (GET) pendant le test — pour vérifier que le modèle est
 * bien téléchargé depuis le nouvel endpoint `.xlsx`, pas reconstruit côté client. */
function mockApi(report: ClaimImportReport = REPORT, requested: string[] = []) {
  mockFetchRequests((req) => {
    requested.push(`${req.method} ${req.pathname}`);
    if (req.pathname === '/api/v1/me') return { body: ME };
    if (req.pathname === '/api/v1/claims/import/columns/v2') return { body: V2 };
    if (req.pathname === '/api/v1/referential/companies') return { body: COMPANIES };
    if (req.method === 'POST' && req.pathname === '/api/v1/claims/import') return { body: report };
    // Modèle `.xlsx` mis en forme (charte IDA), généré par le backend — la réponse réelle est
    // binaire, seul le contenu JSON mocké est vérifiable ici (le rendu réel est couvert côté
    // backend par `claim-template-xlsx.spec.ts`, round-trip avec le vrai parseur).
    if (req.pathname === '/api/v1/claims/import/template.xlsx') return { body: 'FAKE_XLSX_BYTES' };
    return undefined;
  });
}

describe('Écran 3 — modèle v2 étendu et avertissements (décision PO §5)', () => {
  const downloads: { name: string; blob: Blob }[] = [];

  beforeEach(() => {
    downloads.length = 0;
    let pending: Blob | null = null;
    URL.createObjectURL = (b: Blob) => ((pending = b), 'blob:x');
    URL.revokeObjectURL = () => undefined;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push({ name: this.download, blob: pending! });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('propose un seul modèle (v2 étendu), avec son nombre de colonnes, et le télécharge depuis le backend (.xlsx)', async () => {
    const requested: string[] = [];
    mockApi(REPORT, requested);
    renderWithProviders(<ImportPage />);
    const user = userEvent.setup();

    // Un seul modèle proposé : ni le second modèle (« v1 »), ni le dictionnaire des colonnes.
    expect(screen.queryByRole('button', { name: 'Modèle v1 (.csv)' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /dictionnaire/i })).not.toBeInTheDocument();

    const template = await screen.findByRole('button', { name: 'Télécharger le modèle (.xlsx)' });
    // Retour client 26/11 : canevas du client (25 colonnes), lu d'après les titres — l'infobulle le dit.
    await waitFor(() => expect(template).toBeEnabled());
    expect(template).toHaveAttribute('title', expect.stringContaining('25 colonnes'));
    expect(template).toHaveAttribute('title', expect.stringContaining('leur ordre est libre'));
    expect(template.getAttribute('title')).not.toMatch(/par position|47 colonnes|53 colonnes/);

    await user.click(template);

    // Le modèle n'est plus reconstruit côté client (ex-CSV) : il est téléchargé tel quel depuis
    // le backend, mis en forme avec la charte graphique IDA (`claim-template-xlsx.ts`, testé
    // côté backend avec le vrai parseur dans `claim-template-xlsx.spec.ts`).
    await waitFor(() => expect(downloads.map((d) => d.name)).toEqual(['modele-import-IDA.xlsx']));
    expect(requested).toContain('GET /api/v1/claims/import/template.xlsx');
    const text = await readBlob(downloads[0].blob);
    expect(text).toContain('FAKE_XLSX_BYTES');
  });

  it("affiche une erreur si le téléchargement du modèle échoue (plutôt qu'un fichier vide ou inventé)", async () => {
    mockFetchRequests((req) => {
      if (req.pathname === '/api/v1/me') return { body: ME };
      if (req.pathname === '/api/v1/claims/import/columns/v2') return { body: V2 };
      if (req.pathname === '/api/v1/referential/companies') return { body: COMPANIES };
      if (req.pathname === '/api/v1/claims/import/template.xlsx') return { status: 404, body: { code: 'NOT_FOUND', message: 'Modèle introuvable.' } };
      return undefined;
    });
    renderWithProviders(<ImportPage />);
    const user = userEvent.setup();
    const template = await screen.findByRole('button', { name: 'Télécharger le modèle (.xlsx)' });
    await waitFor(() => expect(template).not.toBeDisabled());
    await user.click(template);
    expect(await screen.findByText('Modèle introuvable.')).toBeInTheDocument();
    expect(downloads).toHaveLength(0);
  });

  it('affiche les avertissements (ligne, colonne, message) à part des motifs d’inéligibilité', async () => {
    mockApi();
    const { container } = renderWithProviders(<ImportPage />);
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByRole('button', { name: 'Télécharger le modèle (.xlsx)' })).toBeEnabled());
    await user.selectOptions(await screen.findByLabelText('Compagnie déclarante'), await screen.findByRole('option', { name: 'CAAT' }));
    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement, new File(['x'], 'lot.csv', { type: 'text/csv' }));

    const warnings = await screen.findByRole('region', { name: 'Avertissements' });
    expect(within(warnings).getByText('Avertissements (1)')).toBeInTheDocument();
    const row = within(warnings).getByText(/code « Z9 » absent/).closest('tr')!;
    expect(row).toHaveTextContent('1');
    expect(row).toHaveTextContent('51 · Code barème Art. 14');
    expect(within(warnings).queryByText('Dommages corporels déclarés')).not.toBeInTheDocument();
    expect(screen.getByText('Dommages corporels déclarés')).toBeInTheDocument();
  });

  it('aucune section d’avertissements quand le rapport n’en contient pas', async () => {
    mockApi({ ...REPORT, warnings: [] });
    const { container } = renderWithProviders(<ImportPage />);
    const user = userEvent.setup();

    await waitFor(() => expect(screen.getByRole('button', { name: 'Télécharger le modèle (.xlsx)' })).toBeEnabled());
    await user.selectOptions(await screen.findByLabelText('Compagnie déclarante'), await screen.findByRole('option', { name: 'CAAT' }));
    await user.upload(container.querySelector('input[type="file"]') as HTMLInputElement, new File(['x'], 'lot.csv', { type: 'text/csv' }));

    await waitFor(() => expect(screen.getByText('Dommages corporels déclarés')).toBeInTheDocument());
    expect(screen.queryByRole('region', { name: 'Avertissements' })).not.toBeInTheDocument();
  });
});
