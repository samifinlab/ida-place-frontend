import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { FetchRequest, mockFetchRequests, mockFetchRouter, renderWithProviders } from '@/test/render';
import { CommissionCaseDetail } from '@/components/commission/CommissionCaseDetail';
import { CommissionCase, CommissionPenaltyResult, CommissionSummary, CompanyView, MeResponse, MembershipRequest, Sanction } from '@/lib/types';
import CommissionPage from './page';

// Retour client 2026-11-08 : la fiche d'une affaire s'ouvre sur sa propre page (`/commission/[id]`)
// — espion sur `router.push` propre à ce fichier (surcharge le stub de vitest.setup.ts).
const pushMock = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  usePathname: () => '/commission',
  useRouter: () => ({ push: pushMock, replace: vi.fn(), back: vi.fn() }),
}));

// Retour client 2026-11-09 : téléchargement du PV de commission — espion sur l'enregistrement du fichier.
const saveBlobMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/save-blob', () => ({ saveBlob: saveBlobMock }));

/** Assertions sur le rôle des affaires scopées à la table. */
function table(): HTMLElement {
  return screen.getByRole('table');
}

const ME_WITH_BOTH: MeResponse = {
  user: { id: 'dev-commission', name: 'Membre Commission (dev)', email: 'commission@uar.dz' },
  role: 'MEMBRE_COMMISSION',
  privileges: ['penaltyOrder', 'pvSign'],
};

const ME_WITHOUT_PENALTY: MeResponse = {
  user: { id: 'dev-auditeur', name: 'Auditeur CSA (dev)', email: 'auditeur@csa.dz' },
  role: 'AUDITEUR_CSA',
  privileges: [],
};

function commissionCase(overrides: Partial<CommissionCase> = {}): CommissionCase {
  return {
    id: 'cc-1',
    reference: 'CSC-2026-011',
    recoursId: 'r-1',
    claimId: 'c-1',
    companyA: 'CAAT',
    companyB: 'SAA',
    amount: 300_000,
    motif: 'Désaccord sur la responsabilité',
    status: 'EN_DELIBERE',
    scheduledAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    daysOpen: 0,
    overdue: false,
    ...overrides,
  };
}

const SUMMARY: CommissionSummary = {
  pendingCount: 5,
  overdue15dCount: 2,
  recoursFondesCount: 2,
  oppositionsFondeesCount: 2,
};

function sanction(overrides: Partial<Sanction> = {}): Sanction {
  return {
    id: 'san-1',
    commissionCaseId: 'cc-1',
    companyCode: 'CAAT',
    type: 'AVERTISSEMENT',
    amount: undefined,
    reason: 'Retard de saisie',
    orderedAt: new Date().toISOString(),
    orderedBy: 'Membre Commission (dev)',
    status: 'PRONONCEE',
    ...overrides,
  };
}

function mockCommissionApi(
  me: MeResponse,
  cases: CommissionCase[],
  onPenalty?: (id: string) => CommissionPenaltyResult,
  sanctions: Sanction[] = [],
) {
  mockFetchRouter((pathname, url) => {
    if (pathname === '/api/v1/me') return me;
    if (pathname === '/api/v1/commission/summary') return SUMMARY;
    if (pathname === '/api/v1/commission/cases') {
      const status = url.searchParams.get('status');
      const q = url.searchParams.get('q')?.toLowerCase();
      const rows = cases.filter((c) => (!status || c.status === status) && (!q || [c.reference, c.claimRef ?? ''].some((v) => v.toLowerCase().includes(q))));
      return { page: 1, total: rows.length, items: rows };
    }
    const detailMatch = /^\/api\/v1\/commission\/cases\/([^/]+)$/.exec(pathname);
    if (detailMatch) return cases.find((c) => c.id === detailMatch[1]);
    if (pathname === '/api/v1/commission/sanctions') return { page: 1, total: sanctions.length, items: sanctions };
    const penaltyMatch = /^\/api\/v1\/commission\/cases\/(.+)\/penalty$/.exec(pathname);
    if (penaltyMatch && onPenalty) return onPenalty(penaltyMatch[1]);
    if (/^\/api\/v1\/commission\/cases\/[^/]+\/pv\.pdf$/.test(pathname)) return '%PDF-1.3';
    const pvMatch = /^\/api\/v1\/commission\/cases\/(.+)\/pv-sign$/.exec(pathname);
    if (pvMatch) return { ...cases.find((c) => c.id === pvMatch[1])!, pv: { signedBy: 'dev-commission', signedAt: new Date().toISOString(), ref: 'PV-2026-1' } };
    // AttachmentsPanel (QUESTIONS_UAR.md §9) — aucune pièce jointe dans ces tests, pas le sujet ici.
    if (pathname === '/api/v1/documents') return [];
    // Dossier IDA du dossier c-1 (« Consulter le dossier IDA ») ; les autres dossiers n'en ont pas (404).
    if (pathname === '/api/v1/matching/by-claim/c-1') return { id: 'm-1' };
    return undefined;
  });
}

/**
 * Écran Commission (/commission, écran 7, Module E §6.7) — prononcé de
 * pénalité (privilège `penaltyOrder`) et signature du PV (privilège
 * `pvSign`), tous deux refusables indépendamment (B.7).
 */
describe('Écran Commission (/commission)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // Modèle de liste 16/12 : colonne « Affaire » = référence CSC, puis « n° recours · n° dossier » dessous.
  it('affiche la référence CSC de l’affaire, puis le n° REC du recours et le n° de dossier, jamais l’UUID', async () => {
    mockCommissionApi(ME_WITH_BOTH, [commissionCase({ id: '0b5f7c2e-1111-4111-8111-000000000011', recoursReference: 'REC-2026-00296', claimRef: 'DOS-2026-00002' })]);
    renderWithProviders(<CommissionPage />);

    await waitFor(() => expect(within(table()).getByText('REC-2026-00296 · DOS-2026-00002')).toBeInTheDocument());
    expect(within(table()).getByText('CSC-2026-011')).toBeInTheDocument();
    expect(within(table()).queryByText('0b5f7c2e')).not.toBeInTheDocument();
  });

  it('affiche la file des dossiers en commission avec leur phase (libellé relabellisé, A.4/guide)', async () => {
    mockCommissionApi(ME_WITH_BOTH, [commissionCase()]);
    renderWithProviders(<CommissionPage />);

    await waitFor(() => expect(within(table()).getByText('CSC-2026-011')).toBeInTheDocument());
    // EN_DELIBERE -> "Audience" (relabellisage d'affichage, voir HANDOFF.md ;
    // la valeur `status` et la logique métier restent inchangées). Le même
    // badge d'état apparaît aussi dans l'en-tête du panneau de détail
    // (auto-sélectionné) — scopé à la table pour une correspondance unique.
    expect(within(table()).getByText('Audience')).toBeInTheDocument();
  });

  /**
   * Colonne « Conciliation (15 j) » (maquette) : délai de l'Art. 24 compté
   * depuis la saisine réelle (`createdAt`), même constante que le back
   * (`overdue15dCount`) — simple calcul d'affichage ; une affaire tranchée
   * affiche sa date de décision réelle (`decidedAt`).
   */
  it('affiche le délai de conciliation de 15 jours (restant, dépassé) et la date de décision réelle', async () => {
    const day = 86_400_000;
    mockCommissionApi(ME_WITH_BOTH, [
      commissionCase({ id: 'cc-1', recoursId: 'r-1', createdAt: new Date(Date.now() - 2 * day - 3_600_000).toISOString() }),
      commissionCase({ id: 'cc-2', recoursId: 'r-2', createdAt: new Date(Date.now() - 20 * day).toISOString() }),
      commissionCase({ id: 'cc-3', recoursId: 'r-3', status: 'PRONONCE', createdAt: '2026-09-01T09:00:00.000Z', decidedAt: '2026-09-15T09:00:00.000Z' }),
    ]);
    renderWithProviders(<CommissionPage />);

    await waitFor(() => expect(within(table()).getByText('r-1 · c-1')).toBeInTheDocument());
    // Modèle 16/12 : jours restants, barre des jours écoulés, échéance ; en retard en rouge ; affaire tranchée : date et durée.
    expect(within(table()).getByText('13 jours restants')).toBeInTheDocument();
    expect(within(table()).getByRole('progressbar', { name: '2 jours écoulés sur 15' })).toHaveAttribute('aria-valuenow', '2');
    expect(within(table()).getByText('En retard de 5 jours')).toBeInTheDocument();
    expect(within(table()).getByText('Décidé le 15/09/2026')).toBeInTheDocument();
    expect(within(table()).getByText('après 14 jours')).toBeInTheDocument();
    expect(within(table()).getByRole('columnheader', { name: 'Conciliation (15 jours)' })).toBeInTheDocument();
  });

  // Retour client 2026-11-08 : sans privilège, les actions sont MASQUÉES (plus affichées puis bloquées).
  it("masque le prononcé d'une pénalité et la signature du PV pour AUDITEUR_CSA (lecture seule, B.7)", async () => {
    mockCommissionApi(ME_WITHOUT_PENALTY, [commissionCase()]);
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);

    await waitFor(() => expect(screen.getByText('Pièces jointes (PV de commission)')).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Prononcer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Signer le PV' })).not.toBeInTheDocument();
    expect(screen.queryByText(/privilège requis/)).not.toBeInTheDocument();
  });

  it('le clic sur une affaire ouvre sa fiche sur une page dédiée (/commission/<id>)', async () => {
    mockCommissionApi(ME_WITH_BOTH, [commissionCase()]);
    renderWithProviders(<CommissionPage />);

    await waitFor(() => expect(within(table()).getByText('CSC-2026-011')).toBeInTheDocument());
    fireEvent.click(within(table()).getByText('CSC-2026-011').closest('tr')!);
    expect(pushMock).toHaveBeenCalledWith('/commission/cc-1');
  });

  it('affiche le n° de dossier sous l’affaire et filtre le rôle par recherche (paramètre serveur `q`)', async () => {
    mockCommissionApi(ME_WITH_BOTH, [
      commissionCase({ id: 'cc-1', reference: 'CSC-2026-011', claimRef: 'ECN-AAA-001' }),
      commissionCase({ id: 'cc-2', reference: 'CSC-2026-012', recoursId: 'r-2', claimRef: 'ECN-BBB-002' }),
    ]);
    renderWithProviders(<CommissionPage />);

    await waitFor(() => expect(within(table()).getByText('r-1 · ECN-AAA-001')).toBeInTheDocument());
    expect(within(table()).queryByRole('columnheader', { name: 'N° dossier' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'BBB' } });
    await waitFor(() => expect(within(table()).queryByText('r-1 · ECN-AAA-001')).not.toBeInTheDocument());
    expect(within(table()).getByText('r-2 · ECN-BBB-002')).toBeInTheDocument();
  });

  // Retour client 2026-11-11 (convention IDA) : la commission examine et décide — ni pénalité ni
  // sanction ; ses membres consultent le dossier IDA avant de décider.
  it('fiche d’affaire : ni pénalité ni sanction, PV conservé, lien vers le dossier IDA', async () => {
    const decided = commissionCase({ status: 'PRONONCE', pv: { signedBy: 'Autre membre', signedAt: new Date().toISOString(), ref: 'PV-cc-1' } });
    mockCommissionApi(ME_WITH_BOTH, [decided]);
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);

    expect(await screen.findByRole('button', { name: 'Télécharger le PV (PDF)' })).toBeInTheDocument();
    expect(screen.getByText('Procès-verbal de la commission')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Prononcer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Proposer la sanction' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Montant (DA)')).not.toBeInTheDocument();
    // Retour client 2026-11-12 : la fiche du dossier IDA, pas la liste des dossiers.
    expect(await screen.findByRole('link', { name: 'Consulter le dossier IDA' })).toHaveAttribute('href', '/matching/m-1');
  });

  it('« Consulter le dossier IDA » sans dossier IDA : repli sur la fiche du dossier', async () => {
    mockCommissionApi(ME_WITH_BOTH, [commissionCase({ claimId: 'c-9' })]);
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    expect(await screen.findByRole('link', { name: 'Consulter le dossier IDA' })).toHaveAttribute('href', '/dossiers/c-9');
  });

  it('PV signé : « Télécharger le PV (PDF) » récupère le PDF du serveur et l’enregistre sous sa référence', async () => {
    const decided = commissionCase({ status: 'PRONONCE', pv: { signedBy: 'Autre membre', signedAt: new Date().toISOString(), ref: 'PV-CSC-2026-011' } });
    mockCommissionApi(ME_WITHOUT_PENALTY, [decided]);
    const fetchMock = vi.mocked(globalThis.fetch);
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);

    fireEvent.click(await screen.findByRole('button', { name: 'Télécharger le PV (PDF)' }));
    await waitFor(() => expect(saveBlobMock).toHaveBeenCalledWith(expect.any(Blob), 'PV-CSC-2026-011.pdf'));
    expect(fetchMock.mock.calls.some(([input]) => String(input).endsWith('/commission/cases/cc-1/pv.pdf'))).toBe(true);
  });

  it('PV non signé : aucun bouton de téléchargement', async () => {
    mockCommissionApi(ME_WITH_BOTH, [commissionCase({ status: 'PRONONCE' })]);
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Signer le PV' })).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Télécharger le PV (PDF)' })).not.toBeInTheDocument();
  });

  // Retour client 2026-11-08 : les KPI de synthèse vivent dans l'onglet « Statistiques ».
  it('affiche les KPI de synthèse dans l’onglet « Statistiques » (et plus au-dessus du rôle)', async () => {
    mockCommissionApi(ME_WITH_BOTH, [commissionCase()]);
    const { container } = renderWithProviders(<CommissionPage />);

    await waitFor(() => expect(within(table()).getByText('CSC-2026-011')).toBeInTheDocument());
    expect(container.querySelector('.cm-kpis')).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Statistiques' }));
    const kpis = () => within(container.querySelector('.cm-kpis') as HTMLElement);
    await waitFor(() => expect(kpis().getByText('5')).toBeInTheDocument());
    expect(kpis().getAllByText('2').length).toBeGreaterThan(0);
    expect(screen.getByText('Affaires par phase')).toBeInTheDocument();
  });

  /**
   * QUESTIONS_UAR.md §9, décision Product Owner 2026-10-18 — vérifie
   * uniquement que `AttachmentsPanel` est bien monté dans le détail du
   * dossier (pas sa couverture exhaustive, voir `AttachmentsPanel.test.tsx`).
   */
  it('affiche la section « Pièces jointes » dans le détail d’un dossier de commission', async () => {
    mockCommissionApi(ME_WITH_BOTH, [commissionCase()]);
    renderWithProviders(<CommissionCaseDetail id="cc-1" />);

    await waitFor(() => expect(screen.getByText('Pièces jointes (PV de commission)')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByText('Aucune pièce jointe.')).toBeInTheDocument());
  });

  // Retour client 2026-11-12 : l'onglet « Sanctions » est retiré (la commission ne sanctionne pas).
  it('les onglets ne proposent plus les sanctions', async () => {
    mockCommissionApi(ME_WITH_BOTH, [commissionCase()], undefined, [sanction()]);
    renderWithProviders(<CommissionPage />);
    await waitFor(() => expect(screen.getByRole('tab', { name: /Rôle des affaires/ })).toBeInTheDocument());
    expect(screen.queryByRole('tab', { name: /Sanctions/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Retard de saisie')).not.toBeInTheDocument();
  });

  // Client 06/12 : plus de compteur dans l'onglet « Rôle des affaires » (le résumé en annonce pourtant 5).
  it('l’onglet « Rôle des affaires » n’affiche plus de compteur', async () => {
    mockCommissionApi(ME_WITH_BOTH, [commissionCase()]);
    renderWithProviders(<CommissionPage />);
    const tab = await screen.findByRole('tab', { name: /Rôle des affaires/ });
    await waitFor(() => expect(screen.getAllByRole('tab').length).toBeGreaterThan(1));
    expect(tab.querySelector('.tab-count')).toBeNull();
    expect(tab).toHaveTextContent(/^Rôle des affaires$/);
  });
});

// Retour client 2026-11-11 : les adhésions et retraits relèvent de l'UAR, pas de l'application —
// l'onglet « Adhésions & retraits » est retiré de l'écran Commission.
describe('Écran Commission — pas d’onglet « Adhésions & retraits »', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('les onglets ne proposent plus les adhésions et retraits', async () => {
    mockCommissionApi(ME_WITH_BOTH, [commissionCase()]);
    renderWithProviders(<CommissionPage />);
    await waitFor(() => expect(screen.getByRole('tab', { name: /Rôle des affaires/ })).toBeInTheDocument());
    expect(screen.queryByRole('tab', { name: /Adhésions/ })).not.toBeInTheDocument();
  });
});
